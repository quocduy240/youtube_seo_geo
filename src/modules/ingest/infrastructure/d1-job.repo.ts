import type { D1Database } from '@cloudflare/workers-types';
import type {
  ChannelRecord,
  IngestInputType,
  IngestJobRecord,
  IngestJobStatus,
} from '../../../core/types';
import type {
  ChannelRepository,
  DiscoveredChannel,
  IngestJobRepository,
} from '../domain/ingest.types';

interface IngestJobRow {
  id: string;
  input_type: IngestInputType;
  target_url: string;
  status: IngestJobStatus;
  total_videos: number;
  processed_videos: number;
  failed_videos: number;
  error_log: string | null;
  created_at: string;
  updated_at: string;
}

interface ChannelRow {
  id: string;
  handle: string;
  name: string;
  url: string;
  auto_sync: number;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapJobRow(row: IngestJobRow): IngestJobRecord {
  return {
    id: row.id,
    inputType: row.input_type,
    targetUrl: row.target_url,
    status: row.status,
    totalVideos: Number(row.total_videos ?? 0),
    processedVideos: Number(row.processed_videos ?? 0),
    failedVideos: Number(row.failed_videos ?? 0),
    errorLog: row.error_log ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapChannelRow(row: ChannelRow): ChannelRecord {
  return {
    id: row.id,
    handle: row.handle,
    name: row.name,
    url: row.url,
    autoSync: Number(row.auto_sync) === 1,
    lastSyncedAt: row.last_synced_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Cloudflare D1 repository for background ingestion jobs (`ingest_jobs` table).
 */
export class D1IngestJobRepository implements IngestJobRepository {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  public async create(job: {
    id: string;
    inputType: IngestInputType;
    targetUrl: string;
    totalVideos: number;
  }): Promise<IngestJobRecord> {
    const now = new Date().toISOString();
    const initialStatus: IngestJobStatus =
      job.totalVideos > 0 ? 'processing' : 'completed';

    await this.db
      .prepare(
        'INSERT INTO ingest_jobs (id, input_type, target_url, status, total_videos, processed_videos, failed_videos, error_log, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0, NULL, ?, ?)',
      )
      .bind(
        job.id,
        job.inputType,
        job.targetUrl,
        initialStatus,
        job.totalVideos,
        now,
        now,
      )
      .run();

    return {
      id: job.id,
      inputType: job.inputType,
      targetUrl: job.targetUrl,
      status: initialStatus,
      totalVideos: job.totalVideos,
      processedVideos: 0,
      failedVideos: 0,
      errorLog: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  public async findById(id: string): Promise<IngestJobRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, input_type, target_url, status, total_videos, processed_videos, failed_videos, error_log, created_at, updated_at FROM ingest_jobs WHERE id = ? LIMIT 1',
      )
      .bind(id)
      .first<IngestJobRow>();

    return row ? mapJobRow(row) : null;
  }

  public async listRecent(limit = 20): Promise<IngestJobRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const result = await this.db
      .prepare(
        'SELECT id, input_type, target_url, status, total_videos, processed_videos, failed_videos, error_log, created_at, updated_at FROM ingest_jobs ORDER BY created_at DESC LIMIT ?',
      )
      .bind(safeLimit)
      .all<IngestJobRow>();

    return (result.results ?? []).map(mapJobRow);
  }

  public async updateStatus(
    id: string,
    status: IngestJobStatus,
    errorLog?: string | null,
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        'UPDATE ingest_jobs SET status = ?, error_log = COALESCE(?, error_log), updated_at = ? WHERE id = ?',
      )
      .bind(status, errorLog ?? null, now, id)
      .run();
  }

  public async incrementProgress(
    id: string,
    delta: { processed?: number; failed?: number; errorNote?: string | null },
  ): Promise<IngestJobRecord | null> {
    const now = new Date().toISOString();
    const processedDelta = delta.processed ?? 0;
    const failedDelta = delta.failed ?? 0;

    await this.db
      .prepare(
        'UPDATE ingest_jobs SET processed_videos = processed_videos + ?, failed_videos = failed_videos + ?, error_log = CASE WHEN ? IS NOT NULL THEN CASE WHEN error_log IS NULL OR error_log = \'\' THEN ? ELSE error_log || char(10) || ? END ELSE error_log END, status = CASE WHEN (processed_videos + ? + failed_videos + ?) >= total_videos THEN CASE WHEN (processed_videos + ?) = 0 AND (failed_videos + ?) > 0 THEN \'failed\' ELSE \'completed\' END ELSE \'processing\' END, updated_at = ? WHERE id = ?',
      )
      .bind(
        processedDelta,
        failedDelta,
        delta.errorNote ?? null,
        delta.errorNote ?? null,
        delta.errorNote ?? null,
        processedDelta,
        failedDelta,
        processedDelta,
        failedDelta,
        now,
        id,
      )
      .run();

    return this.findById(id);
  }
}

/**
 * Cloudflare D1 repository for YouTube channels (`channels` table).
 */
export class D1ChannelRepository implements ChannelRepository {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  public async upsert(
    channel: DiscoveredChannel & { autoSync?: boolean },
  ): Promise<ChannelRecord> {
    const now = new Date().toISOString();
    const autoSyncInt = channel.autoSync === false ? 0 : 1;

    await this.db
      .prepare(
        'INSERT INTO channels (id, handle, name, url, auto_sync, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET handle = excluded.handle, name = excluded.name, url = excluded.url, auto_sync = excluded.auto_sync, updated_at = excluded.updated_at',
      )
      .bind(
        channel.id,
        channel.handle,
        channel.name,
        channel.url,
        autoSyncInt,
        now,
        now,
      )
      .run();

    const saved = await this.findById(channel.id);
    if (!saved) {
      return {
        id: channel.id,
        handle: channel.handle,
        name: channel.name,
        url: channel.url,
        autoSync: autoSyncInt === 1,
        lastSyncedAt: null,
        createdAt: now,
        updatedAt: now,
      };
    }
    return saved;
  }

  public async findById(id: string): Promise<ChannelRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, handle, name, url, auto_sync, last_synced_at, created_at, updated_at FROM channels WHERE id = ? LIMIT 1',
      )
      .bind(id)
      .first<ChannelRow>();

    return row ? mapChannelRow(row) : null;
  }

  public async listAutoSyncEnabled(): Promise<ChannelRecord[]> {
    const result = await this.db
      .prepare(
        'SELECT id, handle, name, url, auto_sync, last_synced_at, created_at, updated_at FROM channels WHERE auto_sync = 1 ORDER BY COALESCE(last_synced_at, \'\') ASC',
      )
      .all<ChannelRow>();

    return (result.results ?? []).map(mapChannelRow);
  }

  public async listAll(): Promise<ChannelRecord[]> {
    const result = await this.db
      .prepare(
        'SELECT id, handle, name, url, auto_sync, last_synced_at, created_at, updated_at FROM channels ORDER BY created_at DESC',
      )
      .all<ChannelRow>();

    return (result.results ?? []).map(mapChannelRow);
  }

  public async markSynced(channelId: string, syncedAtIso: string): Promise<void> {
    await this.db
      .prepare(
        'UPDATE channels SET last_synced_at = ?, updated_at = ? WHERE id = ?',
      )
      .bind(syncedAtIso, syncedAtIso, channelId)
      .run();
  }
}
