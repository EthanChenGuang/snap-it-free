import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * With CRON_SECRET set, only `Authorization: Bearer <CRON_SECRET>` is accepted; Vercel Cron sends it by itself.
 * Without it, the scheduler is recognised by its User-Agent, so the daily jobs run on an unconfigured deployment.
 */
export function isAuthorizedCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret) {
    const token = request.headers.get('authorization')?.match(/^Bearer (.*)$/)?.[1].trim();
    // Equal-length digests: timingSafeEqual needs them, and they hide the length of the secret.
    return token !== undefined && timingSafeEqual(digest(token), digest(secret));
  }
  const userAgent = request.headers.get('user-agent') ?? '';
  return process.env.NODE_ENV === 'production' && userAgent.includes('vercel-cron');
}
