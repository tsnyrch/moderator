Worker source boundaries:

- `index.ts` owns process lifecycle, polling cadence and health.
- `processor.ts` owns durable claims, transactional classification/action state, and Telegram ingestion/checkpoints.
- `types.ts` describes internal snake_case persistence rows. These are not HTTP DTOs.

See the parent README for recovery and external-effect invariants. SQL persistence is a trusted internal boundary; all incoming platform payloads and model results are parsed through Zod before reaching it.
