export type RecommendedDecision = 'advance' | 'hold' | 'reject';

export interface CandidateSummaryResult {
  score: number;
  strengths: string[];
  concerns: string[];
  summary: string;
  recommendedDecision: RecommendedDecision;
}

export interface CandidateSummaryInput {
  candidateId: string;
  documents: string[];
}

export interface SummarizationProvider {
  readonly providerName: string;
  readonly promptVersion: string;
  generateCandidateSummary(
    input: CandidateSummaryInput,
  ): Promise<CandidateSummaryResult>;
}

export const SUMMARIZATION_PROVIDER = Symbol('SUMMARIZATION_PROVIDER');
