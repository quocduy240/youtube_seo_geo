/**
 * Master Knowledge Hub unified Cloudflare Worker entrypoint (`src/index.ts`).
 * Re-exports the modular Hono application factory, `KnowledgeHubService` RPC entrypoint,
 * and Cloudflare `fetch`, `scheduled`, and `queue` handlers on `https://ytgeo.duyvo.win`.
 */
import worker, {
  createWorkerApp,
  KnowledgeHubService,
  runScheduledMaintenance,
  type CreateWorkerAppOptions,
} from './worker';

export {
  createWorkerApp,
  KnowledgeHubService,
  runScheduledMaintenance,
  type CreateWorkerAppOptions,
};
export default worker;
