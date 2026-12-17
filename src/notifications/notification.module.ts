import { DynamicModule, Module } from '@nestjs/common';
import { NotificationHistoryService } from './notification-history.service';
import { NotificationRepository } from './notification.repository';
import { NotificationRetryWorker } from './notification-retry.worker';
import { NotificationService } from './notification.service';
import { NotificationProvider } from './providers/notification.provider';

export interface NotificationModuleOptions {
  readonly repository: NotificationRepository;
  readonly providers: readonly NotificationProvider[];
  readonly now?: () => Date;
  readonly idFactory?: () => string;
}

@Module({})
export class NotificationModule {
  static forRoot(options: NotificationModuleOptions): DynamicModule {
    return {
      module: NotificationModule,
      providers: [
        {
          provide: NotificationService,
          useFactory: () =>
            new NotificationService({
              repository: options.repository,
              providers: options.providers,
              now: options.now,
              idFactory: options.idFactory,
            }),
        },
        {
          provide: NotificationRetryWorker,
          useFactory: () =>
            new NotificationRetryWorker({
              repository: options.repository,
              providers: options.providers,
              now: options.now,
            }),
        },
        {
          provide: NotificationHistoryService,
          useFactory: () => new NotificationHistoryService(options.repository),
        },
      ],
      exports: [
        NotificationService,
        NotificationRetryWorker,
        NotificationHistoryService,
      ],
    };
  }
}
