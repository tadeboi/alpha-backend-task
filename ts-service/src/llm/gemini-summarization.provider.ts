import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  CandidateSummaryInput,
  CandidateSummaryResult,
  RecommendedDecision,
  SummarizationProvider,
} from './summarization-provider.interface';

const PROMPT_VERSION = 'v1';

@Injectable()
export class GeminiSummarizationProvider implements SummarizationProvider {
  private readonly logger = new Logger(GeminiSummarizationProvider.name);
  readonly providerName = 'gemini';
  readonly promptVersion = PROMPT_VERSION;

  constructor(private readonly configService: ConfigService) {}

  async generateCandidateSummary(
    input: CandidateSummaryInput,
  ): Promise<CandidateSummaryResult> {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY');
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const combinedDocs = input.documents
      .map((doc, i) => `--- Document ${i + 1} ---\n${doc}`)
      .join('\n\n');

    const prompt = `You are a recruitment analyst. Evaluate the following candidate documents and return a structured JSON assessment.

Candidate ID: ${input.candidateId}

${combinedDocs}

Return ONLY valid JSON with this exact shape (no markdown, no explanation):
{
  "score": <integer 0-100>,
  "strengths": [<string>, ...],
  "concerns": [<string>, ...],
  "summary": "<2-3 sentence summary>",
  "recommendedDecision": "<advance|hold|reject>"
}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Gemini API error ${response.status}: ${errText}`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };

    const rawText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

    return this.parseResult(rawText);
  }

  private parseResult(raw: string): CandidateSummaryResult {
    const cleaned = raw.replace(/```json|```/g, '').trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      this.logger.error(`Failed to parse Gemini response: ${raw}`);
      throw new Error('LLM returned malformed JSON');
    }

    const obj = parsed as Record<string, unknown>;

    const score = typeof obj['score'] === 'number' ? obj['score'] : NaN;
    const summary = typeof obj['summary'] === 'string' ? obj['summary'] : '';
    const recommendedDecision = (['advance', 'hold', 'reject'] as const).includes(
      obj['recommendedDecision'] as RecommendedDecision,
    )
      ? (obj['recommendedDecision'] as RecommendedDecision)
      : 'hold';

    const strengths = Array.isArray(obj['strengths'])
      ? (obj['strengths'] as unknown[]).filter((s) => typeof s === 'string') as string[]
      : [];
    const concerns = Array.isArray(obj['concerns'])
      ? (obj['concerns'] as unknown[]).filter((s) => typeof s === 'string') as string[]
      : [];

    if (isNaN(score) || !summary) {
      throw new Error('LLM response missing required fields (score, summary)');
    }

    return { score, strengths, concerns, summary, recommendedDecision };
  }
}
