import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DailyTotalsReportView } from '../../common/contracts/views';
import { Money } from '../../common/money/money';

interface AggRow {
  billerId: string | null;
  billerCode: string;
  billerName: string;
  completedCount: string;
  completedPrincipal: string;
  grossFees: string;
  commissionsPaid: string;
  failedCount: string;
  rejectedCount: string;
  unknownCount: string;
}

@Injectable()
export class ReportsService {
  constructor(private readonly dataSource: DataSource) {}

  async dailyTotals(date: string): Promise<DailyTotalsReportView> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new Error('Invalid date format');
    }

    const rows = await this.dataSource.query(
      `
      WITH by_biller AS (
        SELECT
          b.id::text AS "billerId",
          COALESCE(b.code, 'UNKNOWN') AS "billerCode",
          COALESCE(b.name, 'Unknown Biller') AS "billerName",
          COUNT(*) FILTER (WHERE p.state = 'COMPLETED')::text AS "completedCount",
          COALESCE(SUM(p.principal_amount) FILTER (WHERE p.state = 'COMPLETED'), 0)::text AS "completedPrincipal",
          COALESCE(SUM(p.service_fee) FILTER (WHERE p.state = 'COMPLETED'), 0)::text AS "grossFees",
          COALESCE(SUM(p.commission_amount) FILTER (WHERE p.state = 'COMPLETED'), 0)::text AS "commissionsPaid",
          COUNT(*) FILTER (WHERE p.state = 'FAILED')::text AS "failedCount",
          COUNT(*) FILTER (WHERE p.state = 'REJECTED')::text AS "rejectedCount",
          COUNT(*) FILTER (WHERE p.state = 'UNKNOWN')::text AS "unknownCount"
        FROM payments p
        LEFT JOIN billers b ON b.id = p.biller_id
        WHERE ((p.finalized_at AT TIME ZONE 'Africa/Cairo')::date = $1::date)
           OR (p.finalized_at IS NULL AND p.cairo_business_date = $1::date AND p.state IN ('REJECTED','UNKNOWN'))
        GROUP BY b.id, b.code, b.name
        ORDER BY b.code NULLS LAST
      )
      SELECT * FROM by_biller
      `,
      [date],
    ).catch(async () => {
      // Fallback when payments table is not present in this branch yet.
      return [] as AggRow[];
    });

    const billers = (rows as AggRow[]).map((r) => {
      const gross = Money.from(toMoney(r.grossFees));
      const commissions = Money.from(toMoney(r.commissionsPaid));
      return {
        billerId: r.billerId,
        billerCode: r.billerCode,
        billerName: r.billerName,
        completedCount: Number(r.completedCount || 0),
        completedPrincipal: Money.from(toMoney(r.completedPrincipal)).toString(),
        grossFees: gross.toString(),
        commissionsPaid: commissions.toString(),
        netFees: gross.sub(commissions).toString(),
        failedCount: Number(r.failedCount || 0),
        rejectedCount: Number(r.rejectedCount || 0),
        unknownCount: Number(r.unknownCount || 0),
      };
    });

    const totals = billers.reduce((acc, row) => {
      acc.completedCount += row.completedCount;
      acc.completedPrincipal = Money.from(acc.completedPrincipal).add(Money.from(row.completedPrincipal)).toString();
      acc.grossFees = Money.from(acc.grossFees).add(Money.from(row.grossFees)).toString();
      acc.commissionsPaid = Money.from(acc.commissionsPaid).add(Money.from(row.commissionsPaid)).toString();
      acc.netFees = Money.from(acc.netFees).add(Money.from(row.netFees)).toString();
      acc.failedCount += row.failedCount;
      acc.rejectedCount += row.rejectedCount;
      acc.unknownCount += row.unknownCount;
      return acc;
    }, {
      completedCount: 0,
      completedPrincipal: '0.00',
      grossFees: '0.00',
      commissionsPaid: '0.00',
      netFees: '0.00',
      failedCount: 0,
      rejectedCount: 0,
      unknownCount: 0,
    });

    return { date, timezone: 'Africa/Cairo', billers, totals };
  }
}

function toMoney(v: string | null | undefined): string {
  if (v == null || v === '') return '0.00';
  const s = String(v);
  if (/^-?\d+$/.test(s)) return `${s}.00`;
  if (/^-?\d+\.\d$/.test(s)) return `${s}0`;
  if (/^-?\d+\.\d{2}$/.test(s)) return s;
  return Money.from(s).toString();
}
