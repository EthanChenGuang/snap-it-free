import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAuthorizedCronRequest } from './authorize';

const SCHEDULER = { 'user-agent': 'vercel-cron/1.0' };

function authorized(env: { secret?: string; nodeEnv?: string }, headers: Record<string, string>) {
  vi.stubEnv('CRON_SECRET', env.secret);
  vi.stubEnv('NODE_ENV', env.nodeEnv ?? 'production');
  return isAuthorizedCronRequest(new Request('http://localhost/api/cron/job', { headers }));
}

describe('isAuthorizedCronRequest', () => {
  afterEach(() => vi.unstubAllEnvs());

  describe('with CRON_SECRET', () => {
    it('accepts the matching Bearer', () => {
      expect(authorized({ secret: 'secret-1' }, { authorization: 'Bearer secret-1' })).toBe(true);
    });

    // The scheduler sends the value as it was saved, so stray spaces must not stop the daily jobs.
    it('accepts the scheduler when the value was saved with spaces around it', () => {
      const secret = '  secret-1 ';
      expect(authorized({ secret }, { ...SCHEDULER, authorization: `Bearer ${secret}` })).toBe(true);
    });

    it.each([
      ['no header', {}],
      ['a wrong value', { authorization: 'Bearer secret-2' }],
      ['a longer value', { authorization: 'Bearer secret-1x' }],
      ['an empty value', { authorization: 'Bearer ' }],
      ['another scheme', { authorization: 'Basic secret-1' }],
      ['the bare value', { authorization: 'secret-1' }],
    ])('refuses %s, also from the scheduler User-Agent', (_, headers) => {
      expect(authorized({ secret: 'secret-1' }, headers as Record<string, string>)).toBe(false);
      expect(authorized({ secret: 'secret-1' }, { ...SCHEDULER, ...headers })).toBe(false);
    });
  });

  describe.each([undefined, '', '   '])('without CRON_SECRET (%j)', (secret) => {
    it('keeps accepting the scheduler in production only', () => {
      expect(authorized({ secret }, SCHEDULER)).toBe(true);
      expect(authorized({ secret, nodeEnv: 'development' }, SCHEDULER)).toBe(false);
    });

    it('refuses everything else', () => {
      expect(authorized({ secret }, {})).toBe(false);
      expect(authorized({ secret }, { authorization: 'Bearer ' })).toBe(false);
    });
  });
});
