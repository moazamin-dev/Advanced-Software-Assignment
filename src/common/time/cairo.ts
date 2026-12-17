export const CAIRO_TIMEZONE = 'Africa/Cairo';

/**
 * Cairo business date (YYYY-MM-DD) for limits, promotions and daily totals.
 * PostgreSQL stores UTC; the business day is always computed here.
 */
export function cairoBusinessDate(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);

  const get = (type: string): string | undefined => parts.find((p) => p.type === type)?.value;
  const year = get('year');
  const month = get('month');
  const day = get('day');
  if (!year || !month || !day) {
    throw new Error('Failed to resolve Cairo business date');
  }
  return `${year}-${month}-${day}`;
}
