import {
  classifyWithWorkflow,
  DemoClassifier,
  ClassifierInputSchema,
} from '../../../packages/agent-mastra/src/index';
import { ClassificationSchema } from '../../../packages/contracts/src/index';
import { decide } from '../../../packages/moderation-core/src/index';
const raw = process.argv[2] ?? (await Bun.stdin.text());
const input = ClassifierInputSchema.parse(
  JSON.parse(raw || '{"text":"Buy now free money crypto"}'),
);
const classification = await classifyWithWorkflow(input, new DemoClassifier());
const proposal = ClassificationSchema.strip().parse(classification);
const decision = decide({
  classification: proposal,
  source: {
    platform: 'telegram',
    kind: 'demo',
    mode: 'approval',
    enabled: true,
    automatic_actions: [],
  },
  rules: [
    {
      id: 'community-spam',
      version: 1,
      categories: ['spam'],
      min_score: 5,
      action: 'delete',
      enabled: true,
    },
  ],
});
console.info(JSON.stringify({ classification, decision, simulated: true }, null, 2));
