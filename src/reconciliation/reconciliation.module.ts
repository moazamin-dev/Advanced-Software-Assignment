import { DynamicModule, Module } from '@nestjs/common';
import { PaymentRepository } from '../payments/payment.repository';
import { PaymentTransitionService } from '../payments/payment-transition.service';
import { WalletLedgerPort } from '../wallets/wallet-ledger.port';
import { ReconciliationDiscrepancyRepository } from './reconciliation-discrepancy.repository';
import { ReconciliationMatchingService } from './reconciliation.matching.service';
import { ReconciliationResolutionService } from './reconciliation-resolution.service';
import { SettlementFileRepository } from './settlement-file.repository';
import { SettlementIngestionService } from './settlement-ingestion.service';

export interface ReconciliationModuleOptions {
  readonly settlementFileRepository: SettlementFileRepository;
  readonly discrepancyRepository: ReconciliationDiscrepancyRepository;
  readonly paymentRepository: PaymentRepository;
  readonly transitionService: PaymentTransitionService;
  readonly walletLedger: WalletLedgerPort;
  readonly now?: () => Date;
}

@Module({})
export class ReconciliationModule {
  static forRoot(
    options: ReconciliationModuleOptions,
  ): DynamicModule {
    return {
      module: ReconciliationModule,
      providers: [
        {
          provide: SettlementIngestionService,
          useFactory: () =>
            new SettlementIngestionService(
              options.settlementFileRepository,
              options.now,
            ),
        },
        {
          provide: ReconciliationMatchingService,
          useFactory: () =>
            new ReconciliationMatchingService(
              options.discrepancyRepository,
              options.now,
            ),
        },
        {
          provide: ReconciliationResolutionService,
          useFactory: () =>
            new ReconciliationResolutionService({
              paymentRepository: options.paymentRepository,
              transitionService: options.transitionService,
              walletLedger: options.walletLedger,
              discrepancyRepository: options.discrepancyRepository,
              now: options.now,
            }),
        },
      ],
      exports: [
        SettlementIngestionService,
        ReconciliationMatchingService,
        ReconciliationResolutionService,
      ],
    };
  }
}
