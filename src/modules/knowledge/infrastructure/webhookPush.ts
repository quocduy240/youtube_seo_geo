import { ValidationError } from '../../../core/errors';

const PRIVATE_IP_OR_HOST_PATTERNS: readonly RegExp[] = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^0\.0\.0\.0$/,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?fc/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i,
];

/**
 * Validates that an outbound satellite webhook URL uses HTTPS and targets a public host.
 * Prevents Server-Side Request Forgery (SSRF) against loopback/private/metadata networks.
 */
export function validatePublicWebhookUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ValidationError('Webhook URL không hợp lệ.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ValidationError('Webhook URL bắt buộc sử dụng giao thức HTTPS.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_IP_OR_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    throw new ValidationError('Webhook URL không được trỏ tới địa chỉ nội bộ hoặc localhost.');
  }

  return parsed.toString();
}

/**
 * Signs a UTF-8 JSON payload using Web Crypto HMAC-SHA256 (`crypto.subtle`).
 * Pure Web Standard API — zero Node.js `crypto` imports.
 */
export async function signHmacSha256Hex(
  secret: string,
  payload: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signatureBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return Array.from(new Uint8Array(signatureBuffer), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export interface WebhookPushResult {
  delivered: boolean;
  statusCode: number;
  signatureHeader: string;
  timestamp: string;
  targetUrl: string;
}

/**
 * Sends a signed JSON Satellite Brief payload to an external webhook endpoint.
 */
export async function pushSignedSatelliteWebhook(params: {
  webhookUrl: string;
  signingSecret: string;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<WebhookPushResult> {
  const safeUrl = validatePublicWebhookUrl(params.webhookUrl);
  const timestamp = new Date().toISOString();
  const body = JSON.stringify(params.payload);
  const signatureHex = await signHmacSha256Hex(
    params.signingSecret,
    `${timestamp}.${body}`,
  );
  const signatureHeader = `sha256=${signatureHex}`;

  const fetcher = params.fetchImpl ?? fetch;
  const response = await fetcher(safeUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-YtGeo-Timestamp': timestamp,
      'X-YtGeo-Signature': signatureHeader,
      'User-Agent': 'ytseogep-knowledge-compiler/1.0',
    },
    body,
  });

  return {
    delivered: response.ok,
    statusCode: response.status,
    signatureHeader,
    timestamp,
    targetUrl: safeUrl,
  };
}
