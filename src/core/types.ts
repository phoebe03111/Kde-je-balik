import type { Extraction } from "./extraction.js";

/** One email as the mail source hands it to the core. The body is never stored. */
export interface MailMessage {
  id: string;
  from: string;
  subject: string;
  receivedAt: string;
  body: string;
}

/** The evidence behind a fact: the email it came from. */
export interface Source {
  messageId: string;
}

export interface Item {
  name: string;
  quantity: number;
}

export type OrderStatus = "Placed";

export interface Order {
  merchantName: string;
  merchantOrderNumber: string;
  status: OrderStatus;
  placedAt: string | null;
  items: Item[];
  source: Source;
}

// Adapters injected into the core.

export interface MailSource {
  list(): Promise<MailMessage[]>;
}

export interface LlmClient {
  extract(message: MailMessage): Promise<Extraction>;
}

export interface Repository {
  saveOrder(order: Order): Promise<void>;
  listOrders(): Promise<Order[]>;
}
