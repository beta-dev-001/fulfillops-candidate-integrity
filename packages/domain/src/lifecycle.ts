import { DomainError } from './errors.ts';
import type { OrderStatus, ShipmentStatus } from './types.ts';

const orderTransitions: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['ALLOCATED', 'CANCELLED'],
  ALLOCATED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: [],
  CANCELLED: []
};
const shipmentTransitions: Record<ShipmentStatus, ShipmentStatus[]> = {
  QUEUED: ['PACKED'],
  PACKED: ['DISPATCHED'],
  DISPATCHED: ['DELIVERED'],
  DELIVERED: []
};
export function assertOrderTransition(from: OrderStatus, to: OrderStatus): void {
  if (!orderTransitions[from]?.includes(to)) throw new DomainError('INVALID_ORDER_STATE', 'Cannot move order from ' + from + ' to ' + to, 409);
}
export function assertShipmentTransition(from: ShipmentStatus, to: ShipmentStatus): void {
  if (!shipmentTransitions[from]?.includes(to)) throw new DomainError('INVALID_SHIPMENT_STATE', 'Cannot move shipment from ' + from + ' to ' + to, 409);
}
export function allowedOrderTransitions(from: OrderStatus): readonly OrderStatus[] {
  return [...(orderTransitions[from] ?? [])];
}
export function allowedShipmentTransitions(from: ShipmentStatus): readonly ShipmentStatus[] {
  return [...(shipmentTransitions[from] ?? [])];
}
