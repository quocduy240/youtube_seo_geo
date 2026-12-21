import type { MiddlewareHandler } from 'hono';
import { DEFAULT_ADMIN_EMAIL, isAuthorizedAdminEmail } from './config';
import { ForbiddenError, UnauthorizedError } from './errors';
import type { AuthenticatedAdmin, Env, WorkerBindings } from './types';

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface CfAccessJwtPayload {
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
}

interface CfJwksResponse {
  keys?: Array<JsonWebKey & { kid?: string; alg?: string }>;
}

interface JwksCacheEntry {
  keys: Array<JsonWebKey & { kid?: string; alg?: string }>;
  expiresAt: number;
}

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const jwksCache = new Map<string, JwksCacheEntry>();

function decodeBase64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padding = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padding);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = decodeBase64UrlToBytes(segment);
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

function extractCookieValue(
  cookieHeader: string | undefined,
  cookieName: string,
): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === cookieName && rest.length > 0) {
      return rest.join('=').trim();
    }
  }
  return null;
}

async function fetchCloudflareAccessJwks(
  teamDomain: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Array<JsonWebKey & { kid?: string; alg?: string }>> {
  const normalizedDomain = teamDomain.replace(/\/+$/, '');
  const now = Date.now();
  const cached = jwksCache.get(normalizedDomain);
  if (cached && cached.expiresAt > now) {
    return cached.keys;
  }

  const certsUrl = `${normalizedDomain}/cdn-cgi/access/certs`;
  const parsed = new URL(certsUrl);
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.cloudflareaccess.com')) {
    throw new UnauthorizedError('Invalid Cloudflare Access team domain configuration');
  }

  const response = await fetchImpl(certsUrl, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new UnauthorizedError('Unable to load Cloudflare Access signing certificates');
  }

  const body = (await response.json()) as CfJwksResponse;
  const keys = body.keys ?? [];
  if (keys.length === 0) {
    throw new UnauthorizedError('Cloudflare Access signing key set is empty');
  }

  jwksCache.set(normalizedDomain, {
    keys,
    expiresAt: now + JWKS_CACHE_TTL_MS,
  });
  return keys;
}

/**
 * Cryptographically verifies a Cloudflare Access RS256 JWT using Web Crypto API.
 *
 * @param token - Raw JWT from `Cf-Access-Jwt-Assertion` header or `CF_Authorization` cookie.
 * @param options - Team domain, expected audience tag, and optional JWKS/fetch overrides for testing.
 * @returns Verified JWT payload containing the authenticated user's email.
 */
export async function verifyCloudflareAccessJwt(
  token: string,
  options: {
    teamDomain: string;
    audience: string;
    nowSeconds?: number;
    jwksOverride?: Array<JsonWebKey & { kid?: string; alg?: string }>;
    fetchImpl?: typeof fetch;
  },
): Promise<CfAccessJwtPayload> {
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new UnauthorizedError('Malformed Cloudflare Access JWT');
  }

  const [headerSegment, payloadSegment, signatureSegment] = segments;
  let header: JwtHeader;
  let payload: CfAccessJwtPayload;
  try {
    header = decodeBase64UrlJson<JwtHeader>(headerSegment);
    payload = decodeBase64UrlJson<CfAccessJwtPayload>(payloadSegment);
  } catch {
    throw new UnauthorizedError('Unable to decode Cloudflare Access JWT');
  }

  if (header.alg !== 'RS256') {
    throw new UnauthorizedError('Unsupported JWT signing algorithm');
  }

  const nowSec = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new UnauthorizedError('Cloudflare Access JWT has expired');
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) {
    throw new UnauthorizedError('Cloudflare Access JWT is not yet valid');
  }

  const normalizedDomain = options.teamDomain.replace(/\/+$/, '');
  if (payload.iss && payload.iss.replace(/\/+$/, '') !== normalizedDomain) {
    throw new UnauthorizedError('Cloudflare Access JWT issuer mismatch');
  }

  const audiences = Array.isArray(payload.aud)
    ? payload.aud
    : payload.aud
      ? [payload.aud]
      : [];
  if (!audiences.includes(options.audience)) {
    throw new UnauthorizedError('Cloudflare Access JWT audience mismatch');
  }

  const keys =
    options.jwksOverride ??
    (await fetchCloudflareAccessJwks(normalizedDomain, options.fetchImpl));

  const candidateKeys = header.kid
    ? keys.filter((key) => key.kid === header.kid)
    : keys;
  if (candidateKeys.length === 0) {
    throw new UnauthorizedError('Matching Cloudflare Access signing key not found');
  }

  const signingInput = new TextEncoder().encode(`${headerSegment}.${payloadSegment}`);
  const signatureBytes = decodeBase64UrlToBytes(signatureSegment);
  const signatureBuffer = new Uint8Array(signatureBytes).buffer;

  let isValidSignature = false;
  for (const jwk of candidateKeys) {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signatureBuffer,
      signingInput,
    );
    if (verified) {
      isValidSignature = true;
      break;
    }
  }

  if (!isValidSignature) {
    throw new UnauthorizedError('Invalid Cloudflare Access JWT signature');
  }

  return payload;
}

/**
 * Constant-time verification for `Authorization: Bearer <ADMIN_TOKEN>`.
 */
export function verifyAdminBearerToken(
  request: Request,
  expectedToken: string | undefined,
): boolean {
  const secret = expectedToken?.trim();
  if (!secret) {
    return false;
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return false;
  }

  const candidate = authHeader.slice(7).trim();
  if (candidate.length !== secret.length || candidate.length === 0) {
    return false;
  }

  let mismatch = 0;
  for (let i = 0; i < candidate.length; i += 1) {
    mismatch |= candidate.charCodeAt(i) ^ secret.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Resolves and verifies the administrator identity from an incoming HTTP Request.
 * Supports:
 * 1) Constant-time `Authorization: Bearer <ADMIN_TOKEN>` matching `env.ADMIN_TOKEN`
 * 2) Cryptographically verified Cloudflare Access RS256 JWT matching `ALLOWED_ADMIN_EMAIL`
 * 3) `X-Dev-Admin-Email` in `development` mode only.
 */
export async function resolveAuthenticatedAdmin(
  request: Request,
  env: Partial<Env>,
  options?: {
    jwksOverride?: Array<JsonWebKey & { kid?: string; alg?: string }>;
    fetchImpl?: typeof fetch;
    customTokenVerifier?: (token: string) => Promise<boolean>;
  },
): Promise<AuthenticatedAdmin> {
  const allowedEmail = (env.ALLOWED_ADMIN_EMAIL ?? DEFAULT_ADMIN_EMAIL)
    .trim()
    .toLowerCase();
  const environment = env.ENVIRONMENT ?? 'production';

  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const matchedEnvToken = verifyAdminBearerToken(request, env.ADMIN_TOKEN);
    const matchedCustom =
      !matchedEnvToken && options?.customTokenVerifier
        ? await options.customTokenVerifier(bearer)
        : false;

    if (matchedEnvToken || matchedCustom) {
      return {
        email: allowedEmail,
        source: 'admin-token',
        verifiedAt: new Date().toISOString(),
      };
    }

    throw new UnauthorizedError('Invalid Admin Bearer Token');
  }

  const jwtToken =
    request.headers.get('cf-access-jwt-assertion')?.trim() ||
    extractCookieValue(request.headers.get('cookie') ?? undefined, 'CF_Authorization');

  if (jwtToken) {
    const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim();
    const audience = env.CF_ACCESS_AUD?.trim();
    if (!teamDomain || !audience) {
      throw new UnauthorizedError(
        'Cloudflare Access verification requires CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD',
      );
    }

    const payload = await verifyCloudflareAccessJwt(jwtToken, {
      teamDomain,
      audience,
      jwksOverride: options?.jwksOverride,
      fetchImpl: options?.fetchImpl,
    });

    if (!isAuthorizedAdminEmail(payload.email, allowedEmail)) {
      throw new ForbiddenError(
        `Account is not authorized. Access is locked to ${allowedEmail}.`,
      );
    }

    return {
      email: allowedEmail,
      source: 'cf-access-jwt',
      verifiedAt: new Date().toISOString(),
    };
  }

  if (environment === 'development') {
    const devEmail =
      request.headers.get('x-dev-admin-email')?.trim() ||
      request.headers.get('cf-access-authenticated-user-email')?.trim();

    if (!devEmail) {
      throw new UnauthorizedError(
        'Missing authentication credentials. Provide Authorization: Bearer <ADMIN_TOKEN> or Cf-Access-Jwt-Assertion.',
      );
    }

    if (!isAuthorizedAdminEmail(devEmail, allowedEmail)) {
      throw new ForbiddenError(
        `Account is not authorized. Access is locked to ${allowedEmail}.`,
      );
    }

    return {
      email: allowedEmail,
      source: 'dev-header',
      verifiedAt: new Date().toISOString(),
    };
  }

  throw new UnauthorizedError(
    'Missing Authorization Bearer token or verified Cloudflare Access JWT',
  );
}

/**
 * Hono middleware locking protected admin APIs exclusively to the authorized admin.
 */
export function requireAdminAuth(options?: {
  customTokenVerifier?: (token: string) => Promise<boolean>;
}): MiddlewareHandler<WorkerBindings> {
  return async (c, next) => {
    const admin = await resolveAuthenticatedAdmin(c.req.raw, c.env, {
      customTokenVerifier: options?.customTokenVerifier,
    });
    c.set('admin', admin);
    await next();
  };
}

/**
 * Clears in-memory JWKS cache (used in tests or key rotation).
 */
export function clearJwksCache(): void {
  jwksCache.clear();
}
