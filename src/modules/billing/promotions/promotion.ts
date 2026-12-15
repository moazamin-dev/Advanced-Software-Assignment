import { Money } from '../../../common/money/money';

export interface PromotionRecord {
  billerCode: string;
  startDate: string; // YYYY-MM-DD (Cairo calendar)
  endDate: string; // YYYY-MM-DD inclusive
  active: boolean;
}

export const CAIRO_TIMEZONE = 'Africa/Cairo';

export function cairoDateString(date: Date): string {
  // en-CA yields YYYY-MM-DD
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  const y = get('year');
  const m = get('month');
  const d = get('day');
  if (!y || !m || !d) {
    throw new Error('Failed to resolve Cairo date');
  }
  return `${y}-${m}-${d}`;
}

export function isPromotionApplicable(
  promotion: PromotionRecord | null | undefined,
  at: Date,
): boolean {
  if (!promotion || !promotion.active) return false;
  const day = cairoDateString(at);
  return day >= promotion.startDate && day <= promotion.endDate;
}

export function applyPromotion(principal: Money, fee: Money, promotion: PromotionRecord | null | undefined, at: Date): Money {
  void principal;
  return isPromotionApplicable(promotion, at) ? Money.zero() : fee;
}

export function assertNoPromotionOverlap(
  existing: PromotionRecord[],
  candidate: PromotionRecord,
): void {
  // overlap on same biller when active ranges intersect (inclusive)
  for (const p of existing) {
    if (p.billerCode !== candidate.billerCode) continue;
    if (!p.active || !candidate.active) continue;
    const overlaps = candidate.startDate <= p.endDate && candidate.endDate >= p.startDate;
    if (overlaps) {
      throw new Error(`Promotion overlaps existing promotion for ${candidate.billerCode} (${p.startDate}..${p.endDate})`);
    }
  }
}
