/** Sent when a match was opened (`detail: 'opened'`) and again when the server knows. The badge listens. */
export const MATCHES_CHANGED_EVENT = 'shoumanwu-matches-changed';

/** At the end of a push link. It stays in the browser: neither the server nor a stored page sees it. */
export const OPENED_FROM_PUSH_HASH = '#match';

export async function markMatchOpened(listingId: string): Promise<void> {
  window.dispatchEvent(new CustomEvent(MATCHES_CHANGED_EVENT, { detail: 'opened' }));
  try {
    await fetch(`/api/alerts/matches/${listingId}/read`, { method: 'POST', keepalive: true });
  } catch {
    // The refresh below brings the match back to the badge.
  }
  window.dispatchEvent(new CustomEvent(MATCHES_CHANGED_EVENT));
}
