import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { PaymentStatusPort } from '../../../common/contracts/ports';

/**
 * Reads the current payment state by ledger reference. The payments table is
 * the source of truth; ledger entries only carry the reference code.
 */
@Injectable()
export class TypeOrmPaymentStatusRepository implements PaymentStatusPort {
  constructor(private readonly dataSource: DataSource) {}

  async getStatus(paymentReference: string): Promise<string | null> {
    const rows = await this.dataSource.query(
      `SELECT state FROM payments WHERE payment_ref = $1 LIMIT 1`,
      [paymentReference],
    );
    return rows.length ? String(rows[0].state) : null;
  }
}
