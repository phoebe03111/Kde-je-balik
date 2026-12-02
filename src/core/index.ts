import { projectOrders } from "./projection.js";
import { sanitiseExtraction } from "./sanitise.js";
import type { LlmClient, MailSource, Order, Repository } from "./types.js";

export type * from "./types.js";
export { ExtractionSchema, PARCEL_STATUSES, type Extraction, type ParcelReport } from "./extraction.js";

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
    /**
     * Read mail from the mail source, store one fact per new email, then
     * rebuild every Order, Parcel and Event from all stored facts.
     */
    async ingest(): Promise<IngestResult> {
      const seen = new Set((await repository.listFacts()).map((f) => f.source.messageId));
      const messages = await mailSource.list();
      for (const message of messages) {
        if (seen.has(message.id)) continue;
        seen.add(message.id);
        // The email is untrusted data: it only ever becomes one sanitised fact about itself.
        const extraction = sanitiseExtraction(await llm.extract(message), message.receivedAt);
        await repository.saveFact({
          source: { messageId: message.id },
          receivedAt: message.receivedAt,
          extraction,
        });
      }
      return { orders: projectOrders(await repository.listFacts()) };
    },

    /** Answer a question from tracked data only. Arrives in ticket 05. */
    async ask(_question: string): Promise<never> {
      throw new Error("ask is not implemented yet (ticket 05)");
    },
  };
}

export type Core = ReturnType<typeof createCore>;
