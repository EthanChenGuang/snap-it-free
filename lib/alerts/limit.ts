/** D-101: max active alerts per user. */
export const MAX_ALERTS = 5;

export function canCreateAlert(currentCount: number): boolean {
  return currentCount < MAX_ALERTS;
}

/** The database enforces the same limit (052), for requests that pass the check above at the same time. */
export function isAlertLimitDbError(message: string): boolean {
  return message.includes('Alert limit reached');
}
