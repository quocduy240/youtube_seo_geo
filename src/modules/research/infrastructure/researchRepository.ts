import type { D1Database } from '@cloudflare/workers-types';
import type {
  ResearchDocument,
  ResearchProgress,
  ResearchRepositoryPort,
  ResearchStatus,
} from '../domain/research.types';

interface ResearchRow {
  id: string;
  title: string;
  filename: string;
  r2_key: string;
  content_hash: string;
  char_count: number;
  chunk_count: number;
  next_chunk: number;
  atom_count: number;
  unverified_quotes: number;
  status: ResearchStatus;
  last_error: string | null;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  'id, title, filename, r2_key, content_hash, char_count, chunk_count, next_chunk, atom_count, unverified_quotes, status, last_error, uploaded_by, created_at, updated_at';
const STALE_LOCK_MS = 10 * 60 * 1000;

const toDocument = (row: ResearchRow): ResearchDocument => ({
  id: row.id,
  title: row.title,
  filename: row.filename,
  r2Key: row.r2_key,
  contentHash: row.content_hash,
  charCount: row.char_count,
  chunkCount: row.chunk_count,
  nextChunk: row.next_chunk,
  atomCount: row.atom_count,
  unverifiedQuotes: row.unverified_quotes,
  status: row.status,
  lastError: row.last_error,
  uploadedBy: row.uploaded_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export class D1ResearchRepository implements ResearchRepositoryPort {
  constructor(private readonly db: D1Database) {}

  async create(
    input: Pick<
      ResearchDocument,
      'id' | 'title' | 'filename' | 'r2Key' | 'contentHash' | 'charCount' | 'chunkCount' | 'uploadedBy'
    >,
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        'INSERT INTO research_documents (id, title, filename, r2_key, content_hash, char_count, chunk_count, uploaded_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        input.id,
        input.title,
        input.filename,
        input.r2Key,
        input.contentHash,
        input.charCount,
        input.chunkCount,
        input.uploadedBy,
        now,
        now,
      )
      .run();
  }

  async findById(id: string): Promise<ResearchDocument | null> {
    const row = await this.db
      .prepare(`SELECT ${COLUMNS} FROM research_documents WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<ResearchRow>();
    return row ? toDocument(row) : null;
  }

  async findByHash(contentHash: string): Promise<ResearchDocument | null> {
    const row = await this.db
      .prepare(`SELECT ${COLUMNS} FROM research_documents WHERE content_hash = ? LIMIT 1`)
      .bind(contentHash)
      .first<ResearchRow>();
    return row ? toDocument(row) : null;
  }

  async list(limit = 50): Promise<ResearchDocument[]> {
    const result = await this.db
      .prepare(`SELECT ${COLUMNS} FROM research_documents ORDER BY created_at DESC LIMIT ?`)
      .bind(Math.min(Math.max(limit, 1), 100))
      .all<ResearchRow>();
    return (result.results ?? []).map(toDocument);
  }

  /** Khoá mềm chống bấm đúp (tốn quota hai lần); khoá treo quá 10 phút được lấy lại. */
  async claimForExtraction(id: string): Promise<boolean> {
    const now = new Date();
    const result = await this.db
      .prepare(
        "UPDATE research_documents SET status = 'extracting', updated_at = ? WHERE id = ? AND (status != 'extracting' OR updated_at < ?)",
      )
      .bind(now.toISOString(), id, new Date(now.getTime() - STALE_LOCK_MS).toISOString())
      .run();
    return Number(result.meta?.changes ?? 0) > 0;
  }

  async saveProgress(id: string, progress: ResearchProgress): Promise<void> {
    await this.db
      .prepare(
        'UPDATE research_documents SET next_chunk = ?, atom_count = ?, unverified_quotes = ?, status = ?, last_error = ?, updated_at = ? WHERE id = ?',
      )
      .bind(
        progress.nextChunk,
        progress.atomCount,
        progress.unverifiedQuotes,
        progress.status,
        progress.lastError,
        new Date().toISOString(),
        id,
      )
      .run();
  }
}
