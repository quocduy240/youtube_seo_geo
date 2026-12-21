import type { D1Database } from '@cloudflare/workers-types';
import type { SatelliteBriefRecord, SatelliteTargetRecord } from '../../../core/geoTypes';
import { slugifyVietnamese } from '../domain/ymylGuard';
import {
  mapBriefRow,
  mapTargetRow,
  type SatelliteBriefRow,
  type SatelliteTargetRow,
} from './knowledgeRowMappers';

/**
 * Pure D1 repository for Satellite Target configurations and brief lookups.
 * Strictly zero `--` comments and zero `WITH` CTEs.
 */
export class SatelliteTargetRepository {
  constructor(private readonly db: D1Database) {}

  async listTargets(activeOnly = false): Promise<SatelliteTargetRecord[]> {
    const sql = activeOnly
      ? 'SELECT id, site_name, domain, tone_profile, default_cta, webhook_url, active, created_at, updated_at FROM satellite_targets WHERE active = 1 ORDER BY updated_at DESC LIMIT 100'
      : 'SELECT id, site_name, domain, tone_profile, default_cta, webhook_url, active, created_at, updated_at FROM satellite_targets ORDER BY updated_at DESC LIMIT 100';
    const result = await this.db.prepare(sql).all<SatelliteTargetRow>();
    return (result.results ?? []).map(mapTargetRow);
  }

  async findTargetByDomain(domain: string): Promise<SatelliteTargetRecord | null> {
    const normalized = domain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    const row = await this.db
      .prepare(
        'SELECT id, site_name, domain, tone_profile, default_cta, webhook_url, active, created_at, updated_at FROM satellite_targets WHERE domain = ? LIMIT 1',
      )
      .bind(normalized)
      .first<SatelliteTargetRow>();
    return row ? mapTargetRow(row) : null;
  }

  async findTargetById(targetId: string): Promise<SatelliteTargetRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, site_name, domain, tone_profile, default_cta, webhook_url, active, created_at, updated_at FROM satellite_targets WHERE id = ? LIMIT 1',
      )
      .bind(targetId.trim())
      .first<SatelliteTargetRow>();
    return row ? mapTargetRow(row) : null;
  }

  async upsertTarget(input: {
    id?: string;
    siteName: string;
    domain: string;
    toneProfile?: string;
    defaultCta?: string | null;
    webhookUrl?: string | null;
    active?: boolean;
  }): Promise<SatelliteTargetRecord> {
    const now = new Date().toISOString();
    const normalizedDomain = input.domain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    const id = input.id?.trim() || `tgt_${slugifyVietnamese(normalizedDomain, 48)}`;
    const toneProfile = (input.toneProfile ?? 'giao-duc-am-ap').trim() || 'giao-duc-am-ap';
    const activeFlag = input.active === false ? 0 : 1;

    await this.db
      .prepare(
        'INSERT INTO satellite_targets (id, site_name, domain, tone_profile, default_cta, webhook_url, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(domain) DO UPDATE SET site_name = excluded.site_name, tone_profile = excluded.tone_profile, default_cta = excluded.default_cta, webhook_url = excluded.webhook_url, active = excluded.active, updated_at = excluded.updated_at',
      )
      .bind(
        id,
        input.siteName.trim(),
        normalizedDomain,
        toneProfile,
        input.defaultCta?.trim() || null,
        input.webhookUrl?.trim() || null,
        activeFlag,
        now,
        now,
      )
      .run();

    const stored = await this.findTargetByDomain(normalizedDomain);
    return (
      stored ?? {
        id,
        siteName: input.siteName.trim(),
        domain: normalizedDomain,
        toneProfile,
        defaultCta: input.defaultCta?.trim() || null,
        webhookUrl: input.webhookUrl?.trim() || null,
        active: activeFlag === 1,
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  async deleteTarget(targetId: string): Promise<boolean> {
    const result = await this.db
      .prepare('DELETE FROM satellite_targets WHERE id = ?')
      .bind(targetId)
      .run();
    return Number((result.meta as { changes?: number } | undefined)?.changes ?? 0) > 0;
  }

  async findBriefByIdOrSlug(idOrSlug: string): Promise<SatelliteBriefRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, slug, title, target_keyword, intent_cluster, bluf_summary, atom_ids_json, entity_ids_json, svg_template, markdown_content, schema_jsonld, status, created_at, updated_at FROM satellite_briefs WHERE id = ? OR slug = ? LIMIT 1',
      )
      .bind(idOrSlug, idOrSlug)
      .first<SatelliteBriefRow>();
    return row ? mapBriefRow(row) : null;
  }
}
