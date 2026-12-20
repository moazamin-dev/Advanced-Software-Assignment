import { BillerAdapterFactory } from './biller-adapter.factory';

describe('BillerAdapterFactory', () => {
  it('returns the registered adapter for a known biller', () => {
    const factory = new BillerAdapterFactory();
    expect(factory.getAdapter('ELECTROCO').billerCode).toBe('ELECTROCO');
  });

  it('falls back to a cached generic demo adapter for catalog-added billers', () => {
    const factory = new BillerAdapterFactory();

    const first = factory.getAdapter('GASCO');
    const second = factory.getAdapter('GASCO');

    expect(first.billerCode).toBe('GASCO');
    expect(second).toBe(first);
  });
});
