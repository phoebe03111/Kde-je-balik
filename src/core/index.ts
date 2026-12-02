import { projectOrders } from "./projection";
import { AnswerDraftSchema, groundAnswer, readOnlyTools, type Answer, type QaAgent } from "./qa";
import { sanitiseExtraction } from "./sanitise";
import type { LlmClient, MailMessage, MailSource, Order, Repository } from "./types";

export type * from "./types";
export { ExtractionSchema, PARCEL_STATUSES, type Extraction, type ParcelReport } from "./extraction";
export {
  AnswerDraftSchema,
  isOpen,
  summarise,
  type Answer,
  type AnswerDraft,
  type OrderSummary,
  type ParcelSummary,
  type QaAgent,
  type QaRequest,
  type QaResult,
  type QaTool,
  type QaToolCall,
} from "./qa";

export interface CoreDeps {
  mailSource: MailSource;
  llm: LlmClient;
  repository: Repository;
  /** Answers questions in `ask`. Needed only for `ask`. */
  qa?: QaAgent;
  /** The current time; injected so tests and evals can fix "today". */
  now?: () => Date;
  /** The person's IANA time zone, which decides what "today" is. */
  timeZone?: string;
}

export interface IngestResult {
  orders: Order[];
}

export function createCore({
  mailSource,
  llm,
  repository,
  qa,
  now = () => new Date(),
  timeZone = "Europe/Prague",
}: CoreDeps) {
  const loadOrders = async () => projectOrders(await repository.listFacts(), await repository.listCollected());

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
      return { orders: await loadOrders() };
    },

    /** Every tracked Order, as the last ingest and the person's ticks left it. */
    async orders(): Promise<Order[]> {
      return loadOrders();
    },

    /**
     * The person ticks (or unticks) an Order as Collected. This is the only
     * way an Order becomes Collected; no email can set it.
     */
    async setCollected(merchantOrderNumber: string, collected: boolean): Promise<void> {
      const tracked = (await loadOrders()).some((o) => o.merchantOrderNumber === merchantOrderNumber);
      if (!tracked) throw new Error(`No tracked Order ${merchantOrderNumber}`);
      await repository.setCollected({ merchantOrderNumber, at: collected ? now().toISOString() : null });
    },

    /**
     * The email behind a Source, for the Demo-mode viewer. Only an email that a
     * stored fact came from can be read, never an arbitrary message id.
     */
    async source(messageId: string): Promise<MailMessage | null> {
      const facts = await repository.listFacts();
      if (!facts.some((f) => f.source.messageId === messageId)) return null;
      return mailSource.get(messageId);
    },

    /**
     * Answer a question from tracked data only. The Q&A agent sees the tracked
     * Orders through read-only tools, never email; the Orders in the answer are
     * built from tracked data, so the agent cannot invent one.
     */
    async ask(question: string): Promise<Answer> {
      if (!qa) throw new Error("ask needs a Q&A agent (CoreDeps.qa)");
      const at = now();
      const { draft } = await qa.answer({
        question,
        now: at.toISOString(),
        // en-CA formats a date as YYYY-MM-DD.
        today: at.toLocaleDateString("en-CA", { timeZone }),
        timeZone,
        tools: readOnlyTools(loadOrders),
      });
      return groundAnswer(AnswerDraftSchema.parse(draft), await loadOrders());
    },
  };
}

export type Core = ReturnType<typeof createCore>;
