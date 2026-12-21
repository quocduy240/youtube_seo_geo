import type { R2Bucket } from '@cloudflare/workers-types';
import { buildR2Key } from '../../../core/config';
import type {
  RawStorageRepository,
  RawYouTubeVideo,
} from '../domain/ingest.types';

/**
 * Cloudflare R2 implementation storing heavy/immutable raw video payloads,
 * transcripts, and generated export files outside Cloudflare D1.
 */
export class R2RawStorageRepository implements RawStorageRepository {
  private readonly bucket: R2Bucket;

  constructor(bucket: R2Bucket) {
    this.bucket = bucket;
  }

  /**
   * Stores raw YouTube video payload at `raw/{channelId}/{videoId}.json`.
   */
  public async saveRawVideo(
    channelId: string,
    videoId: string,
    payload: RawYouTubeVideo,
  ): Promise<string> {
    const safeChannel = channelId.trim() || 'standalone';
    const key = buildR2Key.rawVideo(safeChannel, videoId);
    await this.bucket.put(key, JSON.stringify(payload, null, 2), {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
      },
      customMetadata: {
        videoId,
        channelId: safeChannel,
        source: payload.source,
      },
    });
    return key;
  }

  /**
   * Retrieves a previously stored raw video JSON document from R2.
   */
  public async getRawVideo(r2Key: string): Promise<RawYouTubeVideo | null> {
    const obj = await this.bucket.get(r2Key);
    if (!obj) {
      return null;
    }
    const text = await obj.text();
    return JSON.parse(text) as RawYouTubeVideo;
  }

  /**
   * Stores plain-text transcript at `transcripts/{videoId}.txt`.
   */
  public async saveTranscript(
    videoId: string,
    transcript: string,
  ): Promise<string> {
    const key = buildR2Key.transcript(videoId);
    await this.bucket.put(key, transcript, {
      httpMetadata: {
        contentType: 'text/plain; charset=utf-8',
      },
      customMetadata: {
        videoId,
      },
    });
    return key;
  }

  /**
   * Retrieves a stored transcript from R2.
   */
  public async getTranscript(r2Key: string): Promise<string | null> {
    const obj = await this.bucket.get(r2Key);
    if (!obj) {
      return null;
    }
    return await obj.text();
  }

  /**
   * Persists an export artifact at `exports/{jobId}.{extension}`.
   */
  public async saveExportArtifact(
    jobId: string,
    extension: string,
    content: string,
    contentType: string,
  ): Promise<string> {
    const key = buildR2Key.exportArtifact(jobId, extension);
    await this.bucket.put(key, content, {
      httpMetadata: {
        contentType,
      },
      customMetadata: {
        jobId,
      },
    });
    return key;
  }
}
