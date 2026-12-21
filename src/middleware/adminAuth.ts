import type { Context, Next } from 'hono';
import { DEFAULT_ADMIN_EMAIL } from '../core/config';
import type { Env, WorkerBindings } from '../core/types';

/**
 * Constant-time string comparison preventing timing side-channel leaks.
 */
function timingSafeMatch(candidate: string, expected: string): boolean {
  if (candidate.length !== expected.length || candidate.length === 0) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < candidate.length; i += 1) {
    mismatch |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Strict single-administrator middleware locking protected routes exclusively
 * to `quocduy240@gmail.com` via Cloudflare Access header or constant-time Bearer token.
 */
export async function requireAdmin(
  c: Context<WorkerBindings> | Context<{ Bindings: Env }>,
  next: Next,
): Promise<Response | void> {
  const allowedEmail = (
    c.env.ADMIN_EMAIL ||
    c.env.ALLOWED_ADMIN_EMAIL ||
    DEFAULT_ADMIN_EMAIL
  )
    .trim()
    .toLowerCase();

  const cfEmail = c.req
    .header('cf-access-authenticated-user-email')
    ?.trim()
    .toLowerCase();
  const adminEmailHeader = c.req.header('x-admin-email')?.trim().toLowerCase();
  const authHeader = c.req.header('authorization')?.trim() ?? '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';

  const bearerValid = Boolean(
    c.env.ADMIN_TOKEN && timingSafeMatch(bearerToken, c.env.ADMIN_TOKEN.trim()),
  );

  const isCfAccessAllowed = Boolean(cfEmail && cfEmail === allowedEmail);
  const isBearerAllowed = Boolean(
    bearerValid && (!adminEmailHeader || adminEmailHeader === allowedEmail),
  );

  if (isCfAccessAllowed || isBearerAllowed) {
    await next();
    return;
  }

  return c.json({ ok: false, error: 'Unauthorized: Admin access only' }, 401);
}
