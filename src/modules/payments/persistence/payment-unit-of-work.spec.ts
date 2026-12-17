import { DataSource, EntityManager } from 'typeorm';
import { PaymentUnitOfWork } from './payment-unit-of-work';

describe('PaymentUnitOfWork', () => {
  it('shares one transaction manager with all nested ports', async () => {
    const txManager = { marker: 'tx' } as unknown as EntityManager;
    const defaultManager = { marker: 'default' } as unknown as EntityManager;
    const transaction = jest.fn(async (work: (manager: EntityManager) => Promise<string>) => work(txManager));
    const dataSource = { transaction, manager: defaultManager } as unknown as DataSource;
    const uow = new PaymentUnitOfWork(dataSource);

    expect(uow.manager).toBe(defaultManager);
    const result = await uow.run(async () => {
      expect(uow.manager).toBe(txManager);
      return uow.run(async () => {
        expect(uow.manager).toBe(txManager);
        return 'done';
      });
    });

    expect(result).toBe('done');
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(uow.manager).toBe(defaultManager);
  });
});
