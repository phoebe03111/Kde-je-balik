import type { LlmClient, MailSource, Order, Repository } from "./types.js";

export type * from "./types.js";
export { ExtractionSchema, type Extraction } from "./extraction.js";

export interface CoreDeps {
  mailSource: MailSource;
  llm: LlmClient;
  repository: Repository;
}

export interface IngestResult {
  orders: Order[];
}

export function createCore({ mailSource, llm, repository }: CoreDeps) {
  return {
    /** Read mail from the mail source and track every confirmed Order. */
    async ingest(): Promise<IngestResult> {
      const messages = await mailSource.list();
      for (const message of messages) {
        const extraction = await llm.extract(message);
        if (
          extraction.kind !== "order_confirmation" ||
          !extraction.merchantName ||
          !extraction.merchantOrderNumber
        ) {
          continue;
        }
        await repository.saveOrder({
          merchantName: extraction.merchantName,
          merchantOrderNumber: extraction.merchantOrderNumber,
          status: "Placed",
          placedAt: extraction.orderedAt,
          items: extraction.items,
          source: { messageId: message.id },
        });
      }
      return { orders: await repository.listOrders() };
    },

    /** Answer a question from tracked data only. Arrives in ticket 05. */
    async ask(_question: string): Promise<never> {
      throw new Error("ask is not implemented yet (ticket 05)");
    },
  };
}

export type Core = ReturnType<typeof createCore>;
