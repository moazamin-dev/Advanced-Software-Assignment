import { Money } from '../../../common/money/money';
import { FixedFeeStrategy, PercentageFeeStrategy, TieredFeeStrategy } from './fee-strategy';

describe('Fee strategies (FR-16)', () => {
  it('fixed fee: ElectroCo/AquaCo 2.50 EGP', () => {
    const fixed = new FixedFeeStrategy({ fee: '2.50' });
    expect(fixed.calculate(Money.parse('100.00')).toString()).toBe('2.50');
    expect(fixed.calculate(Money.parse('340.00')).toString()).toBe('2.50');
  });

  it('percentage with minimum and HALF_UP: TopUpNet 1.5% min 1.00', () => {
    const pct = new PercentageFeeStrategy({ rate: '0.015', minimumFee: '1.00' });
    expect(pct.calculate(Money.parse('50.00')).toString()).toBe('1.00'); // 0.75 < min
    expect(pct.calculate(Money.parse('100.00')).toString()).toBe('1.50');
    expect(pct.calculate(Money.parse('150.50')).toString()).toBe('2.26'); // 2.2575 -> 2.26
    expect(pct.calculate(Money.parse('1000.10')).toString()).toBe('15.00'); // 15.0015 -> 15.00
  });

  it('tiered internet fee: <=200 => 2.00, >200 => 4.00', () => {
    const tiered = new TieredFeeStrategy({ tier1Fee: '2.00', tier2Fee: '4.00', threshold: '200.00' });
    expect(tiered.calculate(Money.parse('200.00')).toString()).toBe('2.00');
    expect(tiered.calculate(Money.parse('200.01')).toString()).toBe('4.00');
  });
});
