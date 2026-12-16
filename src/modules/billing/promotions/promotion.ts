import { Money } from '../../../common/money/money';
import { CAIRO_TIMEZONE, cairoBusinessDate } from '../../../common/time/cairo';

export interface PromotionRecord {
  billerCode: string;
  startDate: string; // YYYY-MM-DD (Cairo calendar)
  endDate: string; // YYYY-MM-DD inclusive
  active: boolean;
}

export { CAIRO_TIMEZONE };
export const cairoDateString = cairoBusinessDate;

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
