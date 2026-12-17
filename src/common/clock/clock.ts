import { Injectable } from '@nestjs/common';
import { ClockPort } from '../contracts/ports';

@Injectable()
export class SystemClock implements ClockPort {
  now(): Date {
    return new Date();
  }
}

function formatLocalDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

function tzOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(instant);

  const get = (type: string): number =>
    Number.parseInt(parts.find((p) => p.type === type)?.value ?? '0', 10);

  const hour = get('hour') === 24 ? 0 : get('hour');
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
  return asUtc - instant.getTime();
}

function localMidnightToUtc(localDate: string, timeZone: string): Date {
  const [y, m, d] = localDate.split('-').map((n) => Number.parseInt(n, 10));
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  const offset1 = tzOffsetMs(new Date(guess), timeZone);
  const candidate = guess - offset1;
  const offset2 = tzOffsetMs(new Date(candidate), timeZone);
  return new Date(guess - offset2);
}

function addDaysToIsoDate(localDate: string, days: number): string {
  const [y, m, d] = localDate.split('-').map((n) => Number.parseInt(n, 10));
  const next = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(next.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function cairoBusinessDayRange(
  instant: Date,
  timeZone = 'Africa/Cairo',
): { fromUtc: Date; toUtc: Date; localDate: string } {
  const localDate = formatLocalDate(instant, timeZone);
  const nextDate = addDaysToIsoDate(localDate, 1);
  return {
    fromUtc: localMidnightToUtc(localDate, timeZone),
    toUtc: localMidnightToUtc(nextDate, timeZone),
    localDate,
  };
}
