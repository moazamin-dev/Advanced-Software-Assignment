export const CATALOG_ROUTE = 'catalog';
export const ADMIN_CATALOG_ROUTE = 'admin';

export function normalizeCode(value: string): string {
  return value.trim().toUpperCase();
}
