import { cairoBusinessDate } from './cairo';

describe('Cairo business date', () => {
  it('rolls the business day over at midnight Cairo time', () => {
    // December is UTC+2 in Cairo: 21:50Z is 23:50 local, 22:01Z is 00:01 next day.
    expect(cairoBusinessDate(new Date('2026-12-10T21:50:00Z'))).toBe('2026-12-10');
    expect(cairoBusinessDate(new Date('2026-12-10T22:01:00Z'))).toBe('2026-12-11');
  });

  it('is independent of the host timezone', () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = 'UTC';
      expect(cairoBusinessDate(new Date('2026-12-10T21:30:00Z'))).toBe('2026-12-10');
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});
