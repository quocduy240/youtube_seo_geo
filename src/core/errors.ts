import type { ApiErrorResponse } from './types';

/**
 * Base structured application error mapped cleanly to HTTP responses.
 */
export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(
    message: string,
    code = 'INTERNAL_ERROR',
    statusCode = 500,
    details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }

  /**
   * Serializes the error into the standardized API error envelope.
   */
  public toResponse(requestId?: string): ApiErrorResponse {
    return {
      ok: false,
      error: {
        code: this.code,
        message: this.message,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
      ...(requestId ? { requestId } : {}),
    };
  }
}

/**
 * Raised when a business invariant in the Domain layer is violated.
 */
export class DomainError extends AppError {
  constructor(message: string, code = 'DOMAIN_ERROR', details?: unknown) {
    super(message, code, 422, details);
  }
}

/**
 * Raised when request input fails schema or format validation.
 */
export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

/**
 * Raised when caller authentication credentials are missing or invalid.
 */
export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(message, 'UNAUTHORIZED', 401);
  }
}

/**
 * Raised when an authenticated caller is not the whitelisted admin account.
 */
export class ForbiddenError extends AppError {
  constructor(message = 'Access restricted to authorized administrator') {
    super(message, 'FORBIDDEN', 403);
  }
}

/**
 * Raised when a requested entity does not exist in D1 or R2.
 */
export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 'NOT_FOUND', 404);
  }
}

/**
 * Raised when AI quota or IP rate limits are exceeded.
 */
export class RateLimitError extends AppError {
  constructor(message = 'Rate limit exceeded', details?: unknown) {
    super(message, 'RATE_LIMIT_EXCEEDED', 429, details);
  }
}

/**
 * Raised when an upstream integration (YouTube, Gemini, Cloudflare Access) fails.
 */
export class ExternalServiceError extends AppError {
  public readonly provider: string;
  public readonly retryable: boolean;

  constructor(
    provider: string,
    message: string,
    options?: { statusCode?: number; retryable?: boolean; details?: unknown },
  ) {
    super(
      message,
      `${provider.toUpperCase()}_SERVICE_ERROR`,
      options?.statusCode ?? 502,
      options?.details,
    );
    this.provider = provider;
    this.retryable = options?.retryable ?? false;
  }
}

/**
 * Raised when AI structured extraction returns empty, malformed, or invalid output.
 */
export class ExtractionFailedError extends AppError {
  constructor(message = 'AI extraction returned invalid or empty structured output', details?: unknown) {
    super(message, 'EXTRACTION_FAILED', 502, details);
  }
}

/**
 * Raised when a health claim violates hard YMYL safety rules and cannot be approved or published.
 */
export class BlockedYmylClaimError extends DomainError {
  constructor(
    message = 'Nội dung chứa khẳng định y khoa cấm (YMYL blocked) và không được phép duyệt xuất bản.',
    details?: unknown,
  ) {
    super(message, 'BLOCKED_YMYL_CLAIM', details);
  }
}

/**
 * Converts unknown thrown values into a safe AppError instance.
 */
export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof Error) {
    return new AppError(error.message, 'UNHANDLED_ERROR', 500);
  }
  return new AppError('Unexpected server error', 'UNHANDLED_ERROR', 500);
}
