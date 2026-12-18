import { DomainError, requireCondition } from './errors.ts';
import type { CreateOrderInput, LineInput } from './types.ts';

export function record(value: unknown): Record<string, unknown> {
  requireCondition(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_INPUT', 'Expected an object');
  return value as Record<string, unknown>;
}
export function nonEmpty(value: unknown, field: string, max = 100): string {
  requireCondition(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max, 'INVALID_INPUT', field + ' must be a nonempty string of at most ' + max + ' characters');
  return (value as string).trim();
}
export function integer(value: unknown, field: string, min = 1, max = 100000): number {
  requireCondition(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max, 'INVALID_INPUT', field + ' must be an integer between ' + min + ' and ' + max);
  return value as number;
}
export function sku(value: unknown): string {
  const normalized = nonEmpty(value, 'sku', 40).toUpperCase();
  requireCondition(/^[A-Z0-9][A-Z0-9-]*$/.test(normalized), 'INVALID_INPUT', 'Invalid SKU');
  return normalized;
}
export function parseOrder(value: unknown): CreateOrderInput {
  const input = record(value);
  requireCondition(Array.isArray(input.lines) && input.lines.length > 0 && input.lines.length <= 50, 'INVALID_INPUT', 'Provide 1–50 order lines');
  const lines = (input.lines as unknown[]).map((value): LineInput => {
    const line = record(value);
    return { sku: sku(line.sku), quantity: integer(line.quantity, 'quantity', 1, 10000) };
  });
  if (new Set(lines.map(line => line.sku)).size !== lines.length) {
    throw new DomainError('DUPLICATE_LINE', 'Each SKU must appear at most once');
  }
  return {
    externalRef: nonEmpty(input.externalRef, 'externalRef', 64),
    customer: nonEmpty(input.customer, 'customer', 120),
    warehouseId: nonEmpty(input.warehouseId, 'warehouseId', 40),
    lines
  };
}
export function pageParams(query: URLSearchParams): { limit: number; offset: number } {
  const limit = query.has('limit') ? Number(query.get('limit')) : 50;
  const offset = query.has('offset') ? Number(query.get('offset')) : 0;
  return { limit: integer(limit, 'limit', 1, 100), offset: integer(offset, 'offset', 0, 1000000) };
}
