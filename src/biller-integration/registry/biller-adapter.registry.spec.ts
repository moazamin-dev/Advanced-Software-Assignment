import { ScriptedBillerAdapter } from '../testing/fakes/scripted-biller.adapter';
import {
  BillerAdapterNotFoundError,
  DuplicateBillerAdapterError,
} from '../contracts';
import { BillerAdapterRegistry } from './biller-adapter.registry';

describe('BillerAdapterRegistry', () => {
  it('registers an adapter and resolves it by biller code', () => {
    const registry = new BillerAdapterRegistry();
    const adapter = new ScriptedBillerAdapter('ELECTROCO');

    registry.register(adapter);

    expect(registry.has('ELECTROCO')).toBe(true);
    expect(registry.get('ELECTROCO')).toBe(adapter);
  });

  it('lists registered adapters in registration order', () => {
    const registry = new BillerAdapterRegistry();
    const electro = new ScriptedBillerAdapter('ELECTROCO');
    const aqua = new ScriptedBillerAdapter('AQUACO');

    registry.register(electro);
    registry.register(aqua);

    expect(registry.list()).toEqual([electro, aqua]);
  });

  it('rejects a second adapter for the same biller code', () => {
    const registry = new BillerAdapterRegistry();
    registry.register(new ScriptedBillerAdapter('AQUACO'));

    expect(() =>
      registry.register(new ScriptedBillerAdapter('AQUACO')),
    ).toThrow(DuplicateBillerAdapterError);
  });

  it('throws a typed error when no adapter is registered', () => {
    const registry = new BillerAdapterRegistry();

    expect(() => registry.get('NETCO')).toThrow(BillerAdapterNotFoundError);
  });

  it('accepts adapters supplied through the adapter token at construction', () => {
    const adapter = new ScriptedBillerAdapter('TOPUPNET');

    const registry = new BillerAdapterRegistry([adapter]);

    expect(registry.get('TOPUPNET')).toBe(adapter);
  });
});
