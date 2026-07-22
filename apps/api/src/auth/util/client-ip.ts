import type { Request } from 'express';

/**
 * `req.ip` is `''`/`undefined` only in contrived test setups; never real
 * traffic. Shared by every controller that passes an `ip` through to
 * `AuditService.log()`.
 */
export function clientIp(req: Request): string {
  return req.ip ?? '';
}
