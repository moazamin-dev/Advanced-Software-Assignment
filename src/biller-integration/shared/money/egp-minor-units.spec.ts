import {
  addEgpAmounts,
  fromMinorUnits,
  InvalidEgpAmountError,
  toMinorUnits,
} from './egp-minor-units';

describe('EGP minor units', () => {
  it('converts an exact decimal amount to integer piasters', () => {
    expect(toMinorUnits('100.00')).toBe(10000);
    expect(toMinorUnits('0.10')).toBe(10);
    expect(toMinorUnits('0.01')).toBe(1);
    expect(toMinorUnits('12.5')).toBe(1250);
    expect(toMinorUnits('0')).toBe(0);
  });

  it('converts piasters back to an exact 2 dp EGP string', () => {
    expect(fromMinorUnits(10000)).toBe('100.00');
    expect(fromMinorUnits(30)).toBe('0.30');
    expect(fromMinorUnits(0)).toBe('0.00');
    expect(fromMinorUnits(1)).toBe('0.01');
  });

  it('round-trips decimal strings through minor units', () => {
    const amounts = ['0.00', '0.01', '0.10', '100.00', '999999999999.99'];

    for (const amount of amounts) {
      expect(fromMinorUnits(toMinorUnits(amount))).toBe(amount);
    }
  });

  it('adds amounts without floating point drift', () => {
    expect(addEgpAmounts('0.10', '0.20')).toBe('0.30');
    expect(addEgpAmounts('100.00', '2.50', '0.01')).toBe('102.51');
  });

  it.each([
    '1.234',
    '12a.00',
    '-1.00',
    '',
    '   ',
    '1,000.00',
    '.50',
    '1.',
  ])('rejects invalid amount %p', (amount) => {
    expect(() => toMinorUnits(amount)).toThrow(InvalidEgpAmountError);
  });

  it.each([-1, 1.5, Number.NaN])(
    'rejects invalid minor units %p',
    (minorUnits) => {
      expect(() => fromMinorUnits(minorUnits)).toThrow(InvalidEgpAmountError);
    },
  );
});
