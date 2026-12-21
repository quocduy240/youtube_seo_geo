/// <reference types="@cloudflare/workers-types" />
import { WorkerEntrypoint } from 'cloudflare:workers';
import type {
  Env,
  WorkerExecutionContext,
  WorkerQueueBatch,
  WorkerScheduledController,
} from './core/types';
import { consumeIngestQueue } from './modules/ingest/queueConsumer';
import {
  createWorkerApp,
  runScheduledMaintenance,
  type CreateWorkerAppOptions,
} from './worker/app';
import {
  KnowledgeHubCore,
  type ApprovedBriefsRpcResult,
  type EntityGraphRpcResult,
} from './worker/knowledge-hub.rpc';

export { createWorkerApp, runScheduledMaintenance, type CreateWorkerAppOptions };

/**
 * Cloudflare Workers Service Binding RPC Entrypoint (`KnowledgeHubService`).
 * Satellite Workers on the same Cloudflare account bind directly to this entrypoint
 * for sub-millisecond Zero-LLM access without public HTTP round-trips.
 */
export class KnowledgeHubService extends WorkerEntrypoint<Env> {
  async getApprovedBriefs(
    targetSite: string,
    limit = 20,
  ): Promise<ApprovedBriefsRpcResult> {
    return new KnowledgeHubCore(this.env).getApprovedBriefs(targetSite, limit);
  }

  async getEntityGraph(entitySlug: string): Promise<EntityGraphRpcResult> {
    return new KnowledgeHubCore(this.env).getEntityGraph(entitySlug);
  }

  async getGeoLlmsSummary(): Promise<string> {
    return new KnowledgeHubCore(this.env).getGeoLlmsSummary();
  }
}

const workerApp = createWorkerApp();

/**
 * Cloudflare Worker entrypoint exporting HTTP fetch (+ Static Assets fallback),
 * daily Self-Healing Cron Trigger (`0 2 * * *`), Queue consumer, and RPC Service.
 */
export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: WorkerExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const isBackendRoute =
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/video/') ||
      url.pathname === '/llms.txt' ||
      url.pathname === '/llms-full.txt' ||
      url.pathname === '/sitemap.xml' ||
      url.pathname === '/robots.txt';

    if (isBackendRoute) {
      return workerApp.fetch(request, env, ctx);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request as never) as unknown as Promise<Response>;
    }

    return new Response('Static assets binding (ASSETS) not configured', { status: 404 });
  },

  async scheduled(
    _controller: WorkerScheduledController,
    env: Env,
    ctx: WorkerExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(runScheduledMaintenance(env, ctx).then(() => undefined));
  },

  async queue(batch: WorkerQueueBatch, env: Env): Promise<void> {
    await consumeIngestQueue(batch, env);
  },
};
