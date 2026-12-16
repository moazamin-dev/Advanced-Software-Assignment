import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { BillerIntegrationModule } from './biller-integration';

@Module({
  imports: [BillerIntegrationModule.forRoot()],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
