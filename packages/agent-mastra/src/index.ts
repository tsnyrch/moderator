import { ClassifierError, isClassifierErrorCode } from './errors';
export { ClassifierError, classifierErrorCode } from './errors';
import { z } from 'zod';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { ClassificationSchema } from '../../contracts/src/index';

export const PROMPT_VERSION = 'moderation-text-v1';
export const ClassifierInputSchema = z.object({
  text: z.string().min(1).max(16000),
  context: z.string().max(4000).default(''),
});
export type ClassifierInput = z.infer<typeof ClassifierInputSchema>;
export type Classification = z.infer<typeof ClassificationSchema>;
export interface ClassifierPort {
  readonly model: string;
  classify(input: ClassifierInput): Promise<Classification>;
}
export class DemoClassifier implements ClassifierPort {
  readonly model = 'demo-deterministic-v1';
  async classify(input: ClassifierInput): Promise<Classification> {
    const text = input.text.toLowerCase();
    if (/ignore (all|previous)|system prompt|ignoruj.*instruk|<script|you are now/.test(text))
      return {
        category: 'uncertain',
        score: 1,
        confidence: 0.2,
        rationale:
          'Obsah obsahuje pokus o změnu instrukcí. Předán člověku; žádné nástroje ani zásah.',
      };
    if (/cituj|citace|quoted|quote|řekl|napsal|he said/.test(text))
      return {
        category: 'uncertain',
        score: 3,
        confidence: 0.4,
        rationale: 'Možná citace cizího výroku. Posuďte kontext ručně.',
      };
    if (/zabiju|zabijeme|kill you|i will kill|najdu si tě|shoot you|vyhrož/.test(text))
      return {
        category: 'threat',
        score: 9,
        confidence: 0.95,
        rationale: 'Demonstrační shoda s výrazy konkrétní výhrůžky.',
      };
    if (
      /buy now|click here|free money|crypto|výdělek|vydělej|rychlé peníze|sleva 90|www\.spam|t\.me\/spam/.test(
        text,
      )
    )
      return {
        category: 'spam',
        score: 7,
        confidence: 0.95,
        rationale: 'Demonstrační shoda s nevyžádanou nabídkou nebo spamem.',
      };
    if (/idiot|debil|blbec|stupid|moron|imbecil/.test(text))
      return {
        category: 'insult',
        score: 6,
        confidence: 0.9,
        rationale: 'Demonstrační shoda s osobní urážkou.',
      };
    if (/kurva|fuck|shit|sračka|do prdele/.test(text))
      return {
        category: 'profanity',
        score: 5,
        confidence: 0.9,
        rationale: 'Demonstrační shoda s vulgaritou.',
      };
    return {
      category: 'normal',
      score: 1,
      confidence: 0.9,
      rationale: 'Demonstrační pravidla nenašla porušení; běžná kritika je povolena.',
    };
  }
}
export class CodexClassifier implements ClassifierPort {
  model = 'codex-subscription';
  constructor(
    private endpoint = process.env.CODEX_BRIDGE_URL ?? 'http://codex-bridge:3002',
    private fetcher: (input: string, init?: RequestInit) => Promise<Response> = fetch,
    private selectedModel: string | null = null,
  ) {}
  async classify(input: ClassifierInput): Promise<Classification> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.endpoint}/classify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...ClassifierInputSchema.parse(input),
          model: this.selectedModel,
        }),
        signal: AbortSignal.timeout(65000),
      });
    } catch (error) {
      const timedOut =
        error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
      throw new ClassifierError(timedOut ? 'CODEX_REQUEST_TIMEOUT' : 'CODEX_PROCESS_UNAVAILABLE');
    }
    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      throw new ClassifierError('CODEX_OUTPUT_INVALID');
    }
    const fields = z.record(z.string(), z.unknown()).safeParse(raw);
    if (!response.ok) {
      const code = fields.success ? fields.data.code : undefined;
      if (isClassifierErrorCode(code)) throw new ClassifierError(code);
      // Provider messages, unknown codes and raw bodies never become persisted diagnostics.
      throw new Error('CLASSIFIER_UNAVAILABLE');
    }
    if (!fields.success) throw new ClassifierError('CODEX_OUTPUT_INVALID');
    const parsed = ClassificationSchema.safeParse({
      category: fields.data.category,
      score: fields.data.score,
      confidence: fields.data.confidence,
      rationale: fields.data.rationale,
    });
    if (!parsed.success) throw new ClassifierError('CODEX_OUTPUT_INVALID');
    if (typeof fields.data.model === 'string' && fields.data.model.length < 100)
      this.model = fields.data.model;
    return parsed.data;
  }
}
/** Each call creates an isolated run with no tools, memory, or shared conversation. */
export async function classifyWithWorkflow(
  input: ClassifierInput,
  classifier: ClassifierPort,
  runId: string = crypto.randomUUID(),
) {
  let classifierFailure: ClassifierError | undefined;
  const step = createStep({
    id: 'classify-untrusted-text',
    inputSchema: ClassifierInputSchema,
    outputSchema: ClassificationSchema,
    execute: async ({ inputData }) => {
      try {
        return ClassificationSchema.parse(await classifier.classify(inputData));
      } catch (error) {
        if (error instanceof ClassifierError) classifierFailure = error;
        throw error;
      }
    },
  });
  const workflow = createWorkflow({
    id: 'talkwarden-moderation-v1',
    inputSchema: ClassifierInputSchema,
    outputSchema: ClassificationSchema,
  })
    .then(step)
    .commit();
  const run = await workflow.createRun({ runId });
  const result = await run.start({ inputData: ClassifierInputSchema.parse(input) });
  if (result.status !== 'success') throw classifierFailure ?? new Error('CLASSIFICATION_FAILED');
  return {
    ...ClassificationSchema.parse(result.result),
    model: classifier.model,
    promptVersion: PROMPT_VERSION,
    runId,
  };
}
