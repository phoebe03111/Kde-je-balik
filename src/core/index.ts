import { projectOrders } from "./projection.js";
import { AnswerDraftSchema, groundAnswer, readOnlyTools, type Answer, type QaAgent } from "./qa.js";
import { sanitiseExtraction } from "./sanitise.js";
import type { LlmClient, MailSource, Order, Repository } from "./types.js";

export type * from "./types.js";
export { ExtractionSchema, PARCEL_STATUSES, type Extraction, type ParcelReport } from "./extraction.js";
export {
  AnswerDraftSchema,
  isOpen,
  type Answer,
  type AnswerDraft,
  type OrderSummary,
  type ParcelSummary,
  type QaAgent,
  type QaRequest,
  type QaResult,
  type QaTool,
  type QaToolCall,
} from "./qa.js";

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
  const loadOrders = async () => projectOrders(await repository.listFacts());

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
