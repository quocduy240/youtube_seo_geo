export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  module: string;
  message: string;
  requestId?: string;
  meta?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /(api[_-]?key|secret|token|password|authorization|cookie|jwt|credential)/i;

/**
 * Recursively redacts secret-bearing keys before writing structured JSON logs.
 */
export function redactSensitiveMeta(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!input) {
    return undefined;
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = '[REDACTED]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      sanitized[key] = redactSensitiveMeta(value as Record<string, unknown>);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/**
 * Lightweight structured JSON logger tailored for Cloudflare Workers Logs.
 */
export class StructuredLogger {
  private readonly moduleName: string;
  private readonly requestId?: string;

  constructor(moduleName: string, requestId?: string) {
    this.moduleName = moduleName;
    this.requestId = requestId;
  }

  /**
   * Creates a child logger bound to a specific request correlation ID.
   */
  public withRequestId(requestId: string): StructuredLogger {
    return new StructuredLogger(this.moduleName, requestId);
  }

  public debug(message: string, meta?: Record<string, unknown>): void {
    this.emit('debug', message, meta);
  }

  public info(message: string, meta?: Record<string, unknown>): void {
    this.emit('info', message, meta);
  }

  public warn(message: string, meta?: Record<string, unknown>): void {
    this.emit('warn', message, meta);
  }

  public error(message: string, meta?: Record<string, unknown>): void {
    this.emit('error', message, meta);
  }

  private emit(
    level: LogLevel,
    message: string,
    meta?: Record<string, unknown>,
  ): void {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      module: this.moduleName,
      message,
      ...(this.requestId ? { requestId: this.requestId } : {}),
      ...(meta ? { meta: redactSensitiveMeta(meta) } : {}),
    };

    const serialized = JSON.stringify(entry);
    if (level === 'error') {
      console.error(serialized);
    } else if (level === 'warn') {
      console.warn(serialized);
    } else {
      console.log(serialized);
    }
  }
}

/**
 * Factory helper for module-scoped structured loggers.
 */
export function createLogger(
  moduleName: string,
  requestId?: string,
): StructuredLogger {
  return new StructuredLogger(moduleName, requestId);
}
