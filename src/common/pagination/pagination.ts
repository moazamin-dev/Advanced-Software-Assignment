import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export interface PageResponse<T> {
  data: T[];
  page: number;
  limit: number;
  hasNext: boolean;
}

export function buildPage<T>(rows: T[], page: number, limit: number): PageResponse<T> {
  const hasNext = rows.length > limit;
  const data = hasNext ? rows.slice(0, limit) : rows;
  return { data, page, limit, hasNext };
}
