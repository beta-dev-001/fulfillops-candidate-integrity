import { DomainError, requireCondition } from './errors.ts';
import type { Stock } from './types.ts';

export function available(stock: Pick<Stock, 'on_hand' | 'reserved'>): number {
  // Legacy import previews can contain negative stock; display no availability.
  return Math.max(0, stock.on_hand - stock.reserved);
}
export function assertReserve(stock: Stock, quantity: number): void {
  requireCondition(Number.isSafeInteger(quantity) && quantity > 0, 'INVALID_QUANTITY', 'Quantity must be a positive integer');
  if (available(stock) < quantity) {
    throw new DomainError('INSUFFICIENT_STOCK', 'Insufficient stock for ' + stock.sku, 409,
      { sku: stock.sku, requested: quantity, available: available(stock) });
  }
}
export function assertAdjustment(stock: Stock, delta: number): void {
  requireCondition(Number.isSafeInteger(delta) && delta !== 0, 'INVALID_QUANTITY', 'Adjustment must be a nonzero integer');
  requireCondition(stock.on_hand + delta >= stock.reserved, 'RESERVED_STOCK', 'Adjustment would consume reserved stock', 409);
}
