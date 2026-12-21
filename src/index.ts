/**
 * Master Knowledge Hub unified Cloudflare Worker entrypoint (`src/index.ts`).
 * Re-exports the modular Hono application factory and Cloudflare `fetch`, `scheduled`,
 * and `queue` handlers so deployments targeting either `src/worker.ts` or `src/index.ts`
 * run the exact same production pipeline on `https://ytgeo.duyvo.win`.
 */
import worker, { createWorkerApp, type CreateWorkerAppOptions } from './worker';

export { createWorkerApp, type CreateWorkerAppOptions };
export default worker;
