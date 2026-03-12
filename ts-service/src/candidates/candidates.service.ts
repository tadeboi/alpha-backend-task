import { randomUUID } from 'crypto';

import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { AuthUser } from '../auth/auth.types';
import { CandidateDocument } from '../entities/candidate-document.entity';
import { CandidateSummary } from '../entities/candidate-summary.entity';
import { SampleCandidate } from '../entities/sample-candidate.entity';
import { SampleWorkspace } from '../entities/sample-workspace.entity';
import {
  SUMMARIZATION_PROVIDER,
  SummarizationProvider,
} from '../llm/summarization-provider.interface';
import { QueueService } from '../queue/queue.service';
import { CreateCandidateDocumentDto } from './dto/create-candidate-document.dto';

export const SUMMARY_JOB_NAME = 'generate-candidate-summary';

export interface SummaryJobPayload {
  summaryId: string;
  candidateId: string;
}

@Injectable()
export class CandidatesService {
  private readonly logger = new Logger(CandidatesService.name);

  constructor(
    @InjectRepository(SampleWorkspace)
    private readonly workspaceRepo: Repository<SampleWorkspace>,
    @InjectRepository(SampleCandidate)
    private readonly candidateRepo: Repository<SampleCandidate>,
    @InjectRepository(CandidateDocument)
    private readonly documentRepo: Repository<CandidateDocument>,
    @InjectRepository(CandidateSummary)
    private readonly summaryRepo: Repository<CandidateSummary>,
    private readonly queueService: QueueService,
    @Inject(SUMMARIZATION_PROVIDER)
    private readonly summarizationProvider: SummarizationProvider,
  ) {}

  // ── Documents ──────────────────────────────────────────────────────────────

  async uploadDocument(
    user: AuthUser,
    candidateId: string,
    dto: CreateCandidateDocumentDto,
  ): Promise<CandidateDocument> {
    await this.assertCandidateBelongsToWorkspace(candidateId, user.workspaceId);

    const doc = this.documentRepo.create({
      id: randomUUID(),
      candidateId,
      documentType: dto.documentType,
      fileName: dto.fileName.trim(),
      storageKey: dto.storageKey.trim(),
      rawText: dto.rawText,
    });

    return this.documentRepo.save(doc);
  }

  // ── Summaries ──────────────────────────────────────────────────────────────

  async requestSummaryGeneration(
    user: AuthUser,
    candidateId: string,
  ): Promise<CandidateSummary> {
    await this.assertCandidateBelongsToWorkspace(candidateId, user.workspaceId);

    const summary = await this.summaryRepo.save(
      this.summaryRepo.create({
        id: randomUUID(),
        candidateId,
        workspaceId: user.workspaceId,
        status: 'pending',
      }),
    );

    this.queueService.enqueue<SummaryJobPayload>(SUMMARY_JOB_NAME, {
      summaryId: summary.id,
      candidateId,
    });

    this.processSummaryJob(summary.id, candidateId).catch((err: unknown) => {
      this.logger.error(`Background summary job failed for ${summary.id}: ${String(err)}`);
    });

    return summary;
  }

  async listSummaries(
    user: AuthUser,
    candidateId: string,
  ): Promise<CandidateSummary[]> {
    await this.assertCandidateBelongsToWorkspace(candidateId, user.workspaceId);

    return this.summaryRepo.find({
      where: { candidateId, workspaceId: user.workspaceId },
      order: { createdAt: 'DESC' },
    });
  }

  async getSummary(
    user: AuthUser,
    candidateId: string,
    summaryId: string,
  ): Promise<CandidateSummary> {
    await this.assertCandidateBelongsToWorkspace(candidateId, user.workspaceId);

    const summary = await this.summaryRepo.findOne({
      where: { id: summaryId, candidateId, workspaceId: user.workspaceId },
    });

    if (!summary) {
      throw new NotFoundException('Summary not found.');
    }

    return summary;
  }

  // ── Worker logic ───────────────────────────────────────────────────────────

  async processSummaryJob(summaryId: string, candidateId: string): Promise<void> {
    const summary = await this.summaryRepo.findOne({ where: { id: summaryId } });
    if (!summary) {
      this.logger.warn(`processSummaryJob: summary ${summaryId} not found, skipping.`);
      return;
    }

    try {
      const documents = await this.documentRepo.find({ where: { candidateId } });
      const docTexts = documents.map((d) => d.rawText);

      const result = await this.summarizationProvider.generateCandidateSummary({
        candidateId,
        documents: docTexts,
      });

      await this.summaryRepo.save(
        Object.assign(summary, {
          status: 'completed' as const,
          score: result.score,
          strengths: result.strengths,
          concerns: result.concerns,
          summary: result.summary,
          recommendedDecision: result.recommendedDecision,
          provider:
            'providerName' in this.summarizationProvider
              ? (this.summarizationProvider as { providerName: string }).providerName
              : 'unknown',
          promptVersion:
            'promptVersion' in this.summarizationProvider
              ? (this.summarizationProvider as { promptVersion: string }).promptVersion
              : 'v1',
          errorMessage: null,
        }),
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Summary generation failed for ${summaryId}: ${message}`);
      await this.summaryRepo.save(
        Object.assign(summary, {
          status: 'failed' as const,
          errorMessage: message,
        }),
      );
    }
  }

  // ── Access control ─────────────────────────────────────────────────────────

  private async assertCandidateBelongsToWorkspace(
    candidateId: string,
    workspaceId: string,
  ): Promise<SampleCandidate> {
    const candidate = await this.candidateRepo.findOne({
      where: { id: candidateId },
    });

    if (!candidate) {
      throw new NotFoundException('Candidate not found.');
    }

    if (candidate.workspaceId !== workspaceId) {
      throw new ForbiddenException('You do not have access to this candidate.');
    }

    return candidate;
  }
}
