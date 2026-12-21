import { AppError } from '../../../core/errors';

export type ResearchStatus = 'uploaded' | 'extracting' | 'partial' | 'extracted' | 'failed';

export interface ResearchDocument {
  id: string;
  title: string;
  filename: string;
  r2Key: string;
  contentHash: string;
  charCount: number;
  chunkCount: number;
  nextChunk: number;
  atomCount: number;
  unverifiedQuotes: number;
  status: ResearchStatus;
  lastError: string | null;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchProgress {
  nextChunk: number;
  atomCount: number;
  unverifiedQuotes: number;
  status: ResearchStatus;
  lastError: string | null;
}

export interface ResearchRepositoryPort {
  findById(id: string): Promise<ResearchDocument | null>;
  claimForExtraction(id: string): Promise<boolean>;
  saveProgress(id: string, progress: ResearchProgress): Promise<void>;
}

export class ResearchNotFoundError extends AppError {
  constructor() {
    super('Không tìm thấy báo cáo nghiên cứu.', 'RESEARCH_NOT_FOUND', 404);
  }
}

export class ResearchBusyError extends AppError {
  constructor() {
    super('Báo cáo này đang được tách. Thử lại sau vài phút.', 'RESEARCH_BUSY', 409);
  }
}

export class ResearchAiUnavailableError extends AppError {
  constructor() {
    super('Chưa cấu hình GEMINI_API_KEY nên không tách được chủ đề.', 'RESEARCH_AI_UNAVAILABLE', 503);
  }
}
