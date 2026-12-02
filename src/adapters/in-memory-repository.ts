import type { Order, Repository } from "../core/types.js";

export class InMemoryRepository implements Repository {
  private orders: Order[] = [];

  async saveOrder(order: Order): Promise<void> {
    this.orders.push(structuredClone(order));
  }

  async listOrders(): Promise<Order[]> {
    return structuredClone(this.orders);
  }
}
