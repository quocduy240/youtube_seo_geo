import { DEFAULT_PUBLIC_SITE_URL } from '../core/config';
import { ensureD1Schema } from '../core/d1-schema';
import type {
  EntityRecord,
  KnowledgeAtom,
  SatelliteBriefRecord,
  SatelliteTargetRecord,
} from '../core/geoTypes';
import type { Env } from '../core/types';
import { buildKnowledgeGraphLlmsSection } from '../modules/knowledge/application/geoSchemaBuilder';
import { KnowledgeRepository } from '../modules/knowledge/infrastructure/knowledgeRepository';
import { SatelliteTargetRepository } from '../modules/knowledge/infrastructure/satelliteTargetRepository';

export interface ApprovedBriefsRpcResult {
  target: SatelliteTargetRecord | null;
  briefs: SatelliteBriefRecord[];
  approvedAtomCount: number;
  generatedAt: string;
}

export interface EntityGraphRpcResult {
  entity: EntityRecord | null;
  approvedAtoms: KnowledgeAtom[];
  relatedBriefs: SatelliteBriefRecord[];
  generatedAt: string;
}

/**
 * Pure business core backing the Cloudflare Workers Service Binding RPC
 * (`KnowledgeHubService extends WorkerEntrypoint<Env>`).
 * Keeps RPC logic 100% deterministic, Zero-LLM, and directly unit-testable.
 */
export class KnowledgeHubCore {
  constructor(private readonly env: Env) {}

  async getApprovedBriefs(
    targetSite: string,
    limit = 20,
  ): Promise<ApprovedBriefsRpcResult> {
    await ensureD1Schema(this.env.DB);
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const repo = new KnowledgeRepository(this.env.DB);
    const targetRepo = new SatelliteTargetRepository(this.env.DB);

    const [target, briefs, approvedAtoms] = await Promise.all([
      targetSite.trim() ? targetRepo.findTargetByDomain(targetSite) : Promise.resolve(null),
      repo.listSatelliteBriefs(safeLimit, { publicOnly: true }),
      repo.listAtoms({ status: 'approved', limit: 200 }),
    ]);

    const approvedAtomIds = new Set(approvedAtoms.map((a) => a.id));
    const filteredBriefs = briefs.filter(
      (b) =>
        b.status !== 'draft' &&
        (b.status === 'published' || b.atomIds.some((id) => approvedAtomIds.has(id))),
    );

    return {
      target,
      briefs: filteredBriefs,
      approvedAtomCount: approvedAtoms.length,
      generatedAt: new Date().toISOString(),
    };
  }

  async getEntityGraph(entitySlug: string): Promise<EntityGraphRpcResult> {
    await ensureD1Schema(this.env.DB);
    const slug = entitySlug.trim().toLowerCase();
    const repo = new KnowledgeRepository(this.env.DB);
    const [entities, approvedAtoms, links, briefs] = await Promise.all([
      repo.listEntities({ limit: 200 }),
      repo.listAtoms({ status: 'approved', limit: 200 }),
      repo.listLinks(1000),
      repo.listSatelliteBriefs(50, { publicOnly: true }),
    ]);

    const entity = entities.find((e) => e.slug === slug) ?? null;
    if (!entity) {
      return {
        entity: null,
        approvedAtoms: [],
        relatedBriefs: [],
        generatedAt: new Date().toISOString(),
      };
    }

    const linkedAtomIds = new Set(
      links.filter((lnk) => lnk.entityId === entity.id).map((lnk) => lnk.atomId),
    );
    const matchingAtoms = approvedAtoms.filter((a) => linkedAtomIds.has(a.id));
    const matchingBriefs = briefs.filter(
      (b) => b.status !== 'draft' && b.entityIds.includes(entity.id),
    );

    return {
      entity,
      approvedAtoms: matchingAtoms,
      relatedBriefs: matchingBriefs,
      generatedAt: new Date().toISOString(),
    };
  }

  async getGeoLlmsSummary(): Promise<string> {
    await ensureD1Schema(this.env.DB);
    const repo = new KnowledgeRepository(this.env.DB);
    const [entities, approvedAtoms, briefs] = await Promise.all([
      repo.listEntities({ limit: 100 }),
      repo.listAtoms({ status: 'approved', limit: 100 }),
      repo.listSatelliteBriefs(20, { publicOnly: true }),
    ]);

    const siteUrl = (this.env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL)
      .trim()
      .replace(/\/+$/, '');
    return buildKnowledgeGraphLlmsSection({
      siteUrl,
      entities,
      atoms: approvedAtoms,
      briefs: briefs.filter((b) => b.status !== 'draft'),
      detailed: false,
    });
  }
}
