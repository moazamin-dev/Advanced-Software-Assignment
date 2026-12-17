import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SupportPaymentHistoryView } from '../../common/contracts/views';

@Injectable()
export class SupportPaymentsRepository {
  constructor(private readonly dataSource: DataSource) {}

  async findByReference(reference: string): Promise<SupportPaymentHistoryView | null> {
    try {
      const payments = await this.dataSource.query(
        `SELECT p.*, b.code AS biller_code, b.name AS biller_name,
                c.mobile_number AS customer_mobile, c.full_name AS customer_name,
                a.mobile_number AS agent_mobile, a.full_name AS agent_name
         FROM payments p
         LEFT JOIN billers b ON b.id = p.biller_id
         LEFT JOIN accounts c ON c.id = p.customer_id
         LEFT JOIN accounts a ON a.id = p.agent_id
         WHERE p.payment_ref = $1 OR p.biller_reference = $1
         ORDER BY CASE WHEN p.payment_ref = $1 THEN 0 ELSE 1 END, p.id DESC
         LIMIT 2`,
        [reference],
      );
      if (!payments.length) return null;
      if (payments.length > 1 && payments[0].payment_ref !== reference) {
        // ambiguous biller reference
        const err: any = new Error('AMBIGUOUS');
        err.code = 'AMBIGUOUS';
        throw err;
      }
      const p = payments[0];
      const paymentRef = p.payment_ref;
      const paymentId = p.id;
      const [transitions, callbacks, requeryAttempts, notifications, settlementReferences] = await Promise.all([
        this.safeQuery(`SELECT * FROM payment_transitions WHERE payment_id = $1 ORDER BY occurred_at ASC, id ASC`, [paymentId]),
        this.safeQuery(`SELECT * FROM biller_callbacks WHERE payment_ref = $1 ORDER BY received_at ASC, id ASC`, [paymentRef]),
        this.safeQuery(`SELECT * FROM requery_schedules WHERE payment_id = $1 ORDER BY attempt_number ASC, id ASC`, [paymentId]),
        this.safeQuery(`SELECT * FROM notifications WHERE payment_id = $1 ORDER BY created_at ASC, id ASC`, [paymentId]),
        this.safeQuery(
          `SELECT rd.*, sf.file_hash, sf.business_date, sf.status AS settlement_status
           FROM reconciliation_discrepancies rd
           LEFT JOIN settlement_files sf ON sf.id = rd.settlement_file_id
           WHERE rd.payment_ref = $1
           ORDER BY rd.created_at ASC, rd.id ASC`,
          [paymentRef],
        ),
      ]);

      const ledgerEntries = await this.safeQuery(
        `SELECT le.id::text as id, le.wallet_id::text as "walletId", le.entry_type as type, le.bucket,
                le.amount::text as amount, le.currency, le.reference_code as reference, le.created_at as "createdAt"
         FROM ledger_entries le WHERE le.reference_code = $1 ORDER BY le.created_at ASC, le.id ASC`,
        [paymentRef],
      );

      return {
        payment: p,
        transitions,
        ledgerEntries: ledgerEntries.map((e: any) => ({
          id: String(e.id),
          walletId: String(e.walletId),
          type: e.type,
          bucket: e.bucket,
          amount: toMoney(e.amount),
          direction: Number(e.amount) < 0 ? 'DEBIT' : 'CREDIT',
          currency: e.currency ?? 'EGP',
          reference: e.reference,
          createdAt: e.createdAt,
        })),
        callbacks,
        requeryAttempts,
        notifications,
        settlementReferences,
      };
    } catch (err: any) {
      if (err?.code === 'AMBIGUOUS') throw err;
      if (err?.code === '42P01') return null; // missing payments table in this branch
      throw err;
    }
  }

  private async safeQuery(sql: string, params: any[]): Promise<any[]> {
    try { return await this.dataSource.query(sql, params); } catch (err: any) { if (err?.code === '42P01') return []; throw err; }
  }
}

function toMoney(v: any): string {
  const s = String(v ?? '0');
  if (/^-?\d+$/.test(s)) return `${s}.00`;
  if (/^-?\d+\.\d$/.test(s)) return `${s}0`;
  if (/^-?\d+\.\d{2,}$/.test(s)) return Number(s).toFixed(2);
  return s;
}
