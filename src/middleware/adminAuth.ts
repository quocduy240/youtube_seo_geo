import type { Context, Next } from 'hono';
import { resolveAuthenticatedAdmin } from '../core/auth.middleware';
import { DEFAULT_ADMIN_EMAIL } from '../core/config';
import type { Env, WorkerBindings } from '../core/types';

/**
 * Strict single-administrator middleware locking protected routes exclusively
 * to `quocduy240@gmail.com`.
 *
 * Delegates to `resolveAuthenticatedAdmin`, which enforces:
 * - Constant-time `Authorization: Bearer <ADMIN_TOKEN>` verification, OR
 * - Cryptographically verified Cloudflare Access RS256 JWT (`Cf-Access-Jwt-Assertion`).
 *
 * Never trusts an unverified `cf-access-authenticated-user-email` header in production.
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

  try {
    const admin = await resolveAuthenticatedAdmin(c.req.raw, {
      ...c.env,
      ALLOWED_ADMIN_EMAIL: allowedEmail,
    });

    const headerEmail = c.req.header('x-admin-email')?.trim().toLowerCase();
    if (headerEmail && headerEmail !== allowedEmail) {
      return c.json(
        {
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: `Access is locked exclusively to ${allowedEmail}.`,
          },
        },
        403,
      );
    }

    if ('set' in c && typeof c.set === 'function') {
      (c as Context<WorkerBindings>).set('admin', admin);
    }

    await next();
    return;
  } catch (error) {
    const status =
      typeof (error as { statusCode?: number })?.statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 401;
    const message =
      error instanceof Error ? error.message : 'Unauthorized: Admin access only';
    return c.json(
      {
        ok: false,
        error: {
          code: status === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
          message,
        },
      },
      status as 401 | 403,
    );
  }
}
