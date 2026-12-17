import { Money } from '../../../common/money/money';
import { applyPromotion, assertNoPromotionOverlap, cairoDateString, isPromotionApplicable } from './promotion';

describe('Promotion rules (FR-16 / FR-6)', () => {
  it('evaluates inclusive date window in Africa/Cairo', () => {
    const promo = { billerCode: 'NETCO', startDate: '2026-12-01', endDate: '2026-12-10', active: true };
    // 23:30 Cairo on 2026-12-10 is still 2026-12-10 in Cairo (21:30 UTC)
    const inside = new Date('2026-12-10T21:30:00Z');
    // 00:05 Cairo on 2026-12-11 is 2026-12-10 22:05 UTC? (Cairo is UTC+2 in Dec) => 22:05 UTC is 00:05 next day
    const after = new Date('2026-12-10T22:05:00Z');
    expect(cairoDateString(inside)).toBe('2026-12-10');
    expect(isPromotionApplicable(promo, inside)).toBe(true);
    expect(cairoDateString(after)).toBe('2026-12-11');
    expect(isPromotionApplicable(promo, after)).toBe(false);
  });

  it('applies zero fee only when promotion is active in window (biller selected by caller)', () => {
    const netcoPromo = { billerCode: 'NETCO', startDate: '2026-12-01', endDate: '2026-12-10', active: true };
    const at = new Date('2026-12-05T10:00:00Z');
    expect(applyPromotion(Money.parse('200.00'), Money.parse('2.00'), netcoPromo, at).toString()).toBe('0.00');
    // Different biller has no matching promotion => standard fee.
    expect(applyPromotion(Money.parse('100.00'), Money.parse('2.50'), null, at).toString()).toBe('2.50');
  });

  it('rejects overlapping active promotions for same biller', () => {
    const existing = [{ billerCode: 'ELECTROCO', startDate: '2026-12-01', endDate: '2026-12-10', active: true }];
    expect(() =>
      assertNoPromotionOverlap(existing, {
        billerCode: 'ELECTROCO',
        startDate: '2026-12-05',
        endDate: '2026-12-15',
        active: true,
      }),
    ).toThrow(/overlap/i);
  });

  it('allows non-overlapping or different-biller promotions', () => {
    const existing = [{ billerCode: 'ELECTROCO', startDate: '2026-12-01', endDate: '2026-12-10', active: true }];
    expect(() =>
      assertNoPromotionOverlap(existing, {
        billerCode: 'ELECTROCO',
        startDate: '2026-12-11',
        endDate: '2026-12-20',
        active: true,
      }),
    ).not.toThrow();
    expect(() =>
      assertNoPromotionOverlap(existing, {
        billerCode: 'NETCO',
        startDate: '2026-12-05',
        endDate: '2026-12-15',
        active: true,
      }),
    ).not.toThrow();
  });
});
