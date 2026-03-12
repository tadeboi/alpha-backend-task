import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { CandidateDocument } from '../entities/candidate-document.entity';
import { CandidateSummary } from '../entities/candidate-summary.entity';
import { SampleCandidate } from '../entities/sample-candidate.entity';
import { SampleWorkspace } from '../entities/sample-workspace.entity';
import { FakeSummarizationProvider } from '../llm/fake-summarization.provider';
import { SUMMARIZATION_PROVIDER } from '../llm/summarization-provider.interface';
import { QueueService } from '../queue/queue.service';
import { CandidatesService } from './candidates.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const makeRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
});

const WORKSPACE_ID = 'workspace-1';
const CANDIDATE_ID = 'candidate-1';
const AUTH_USER = { userId: 'user-1', workspaceId: WORKSPACE_ID };

const mockCandidate: SampleCandidate = {
  id: CANDIDATE_ID,
  workspaceId: WORKSPACE_ID,
  fullName: 'Alice Smith',
  email: 'alice@example.com',
  createdAt: new Date(),
  workspace: {} as SampleWorkspace,
};

describe('CandidatesService', () => {
  let service: CandidatesService;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let candidateRepo: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let documentRepo: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let summaryRepo: any;
  let queueService: QueueService;

  beforeEach(async () => {
    candidateRepo = makeRepo();
    documentRepo = makeRepo();
    summaryRepo = makeRepo();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CandidatesService,
        { provide: getRepositoryToken(SampleCandidate), useValue: candidateRepo },
        { provide: getRepositoryToken(SampleWorkspace), useValue: makeRepo() },
        { provide: getRepositoryToken(CandidateDocument), useValue: documentRepo },
        { provide: getRepositoryToken(CandidateSummary), useValue: summaryRepo },
        { provide: SUMMARIZATION_PROVIDER, useClass: FakeSummarizationProvider },
        QueueService,
        FakeSummarizationProvider,
      ],
    }).compile();

    service = module.get(CandidatesService);
    queueService = module.get(QueueService);
  });

  // ── Document upload ────────────────────────────────────────────────────────

  describe('uploadDocument', () => {
    it('creates and saves a document for the correct candidate', async () => {
      candidateRepo.findOne.mockResolvedValue(mockCandidate);
      const mockDoc = { id: 'doc-1' } as CandidateDocument;
      documentRepo.create.mockReturnValue(mockDoc);
      documentRepo.save.mockResolvedValue(mockDoc);

      const result = await service.uploadDocument(AUTH_USER, CANDIDATE_ID, {
        documentType: 'resume',
        fileName: 'resume.pdf',
        storageKey: '/uploads/resume.pdf',
        rawText: 'Some resume content here',
      });

      expect(result).toEqual(mockDoc);
      expect(documentRepo.save).toHaveBeenCalledWith(mockDoc);
    });

    it('throws NotFoundException if candidate does not exist', async () => {
      candidateRepo.findOne.mockResolvedValue(null);

      await expect(
        service.uploadDocument(AUTH_USER, 'nonexistent', {
          documentType: 'resume',
          fileName: 'cv.pdf',
          storageKey: '/uploads/cv.pdf',
          rawText: 'text',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException if candidate belongs to different workspace', async () => {
      candidateRepo.findOne.mockResolvedValue({
        ...mockCandidate,
        workspaceId: 'other-workspace',
      });

      await expect(
        service.uploadDocument(AUTH_USER, CANDIDATE_ID, {
          documentType: 'resume',
          fileName: 'cv.pdf',
          storageKey: '/uploads/cv.pdf',
          rawText: 'text',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // ── Summary generation ─────────────────────────────────────────────────────

  describe('requestSummaryGeneration', () => {
    it('enqueues a job and returns a pending summary', async () => {
      candidateRepo.findOne.mockResolvedValue(mockCandidate);
      const pendingSummary = { id: 'sum-1', status: 'pending' } as CandidateSummary;
      summaryRepo.create.mockReturnValue(pendingSummary);
      summaryRepo.save.mockResolvedValue(pendingSummary);
      summaryRepo.findOne.mockResolvedValue(pendingSummary);
      documentRepo.find.mockResolvedValue([]);

      const enqueueSpy = jest.spyOn(queueService, 'enqueue');

      const result = await service.requestSummaryGeneration(AUTH_USER, CANDIDATE_ID);

      expect(result.status).toBe('pending');
      expect(enqueueSpy).toHaveBeenCalledWith(
        'generate-candidate-summary',
        expect.objectContaining({ candidateId: CANDIDATE_ID }),
      );
    });

    it('throws ForbiddenException for wrong workspace', async () => {
      candidateRepo.findOne.mockResolvedValue({ ...mockCandidate, workspaceId: 'other' });
      await expect(service.requestSummaryGeneration(AUTH_USER, CANDIDATE_ID)).rejects.toThrow(ForbiddenException);
    });
  });

  // ── Access control ─────────────────────────────────────────────────────────

  describe('getSummary', () => {
    it('throws ForbiddenException if candidate belongs to different workspace', async () => {
      candidateRepo.findOne.mockResolvedValue({ ...mockCandidate, workspaceId: 'other' });
      await expect(service.getSummary(AUTH_USER, CANDIDATE_ID, 'sum-1')).rejects.toThrow(ForbiddenException);
    });

    it('throws NotFoundException if summary not found', async () => {
      candidateRepo.findOne.mockResolvedValue(mockCandidate);
      summaryRepo.findOne.mockResolvedValue(null);
      await expect(service.getSummary(AUTH_USER, CANDIDATE_ID, 'nonexistent')).rejects.toThrow(NotFoundException);
    });

    it('returns summary when found', async () => {
      const summary = { id: 'sum-1', status: 'completed' } as CandidateSummary;
      candidateRepo.findOne.mockResolvedValue(mockCandidate);
      summaryRepo.findOne.mockResolvedValue(summary);

      const result = await service.getSummary(AUTH_USER, CANDIDATE_ID, 'sum-1');
      expect(result).toEqual(summary);
    });
  });

  // ── Worker logic ───────────────────────────────────────────────────────────

  describe('processSummaryJob', () => {
    it('marks summary as completed with structured output', async () => {
      const pendingSummary = { id: 'sum-1', status: 'pending', candidateId: CANDIDATE_ID } as CandidateSummary;
      summaryRepo.findOne.mockResolvedValue(pendingSummary);
      documentRepo.find.mockResolvedValue([{ rawText: 'I am a great developer' } as CandidateDocument]);
      summaryRepo.save.mockImplementation((s: unknown) => Promise.resolve(s as CandidateSummary));

      await service.processSummaryJob('sum-1', CANDIDATE_ID);

      expect(summaryRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'completed' }),
      );
    });

    it('marks summary as failed on provider error', async () => {
      const pendingSummary = { id: 'sum-1', status: 'pending', candidateId: CANDIDATE_ID } as CandidateSummary;
      summaryRepo.findOne.mockResolvedValue(pendingSummary);
      documentRepo.find.mockResolvedValue([]);
      jest.spyOn(service['summarizationProvider'], 'generateCandidateSummary').mockRejectedValueOnce(new Error('API down'));
      summaryRepo.save.mockImplementation((s: unknown) => Promise.resolve(s as CandidateSummary));

      await service.processSummaryJob('sum-1', CANDIDATE_ID);

      expect(summaryRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'failed', errorMessage: 'API down' }),
      );
    });
  });
});
