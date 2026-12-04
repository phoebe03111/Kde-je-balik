import {
  DEFAULT_FOLLOW_UP_THRESHOLDS,
  followUpReasons,
  localDate,
  type FollowUp,
  type FollowUpThresholds,
} from "./follow-up";
import { project, UNKNOWN_MERCHANT } from "./projection";
import { AnswerDraftSchema, groundAnswer, readOnlyTools, type Answer, type QaAgent, type QaTool } from "./qa";
import type { Extraction } from "./extraction";
import { sanitiseExtraction } from "./sanitise";
import type {
  IgnoreEntry,
  LlmClient,
  MailMessage,
  MailSource,
  Order,
  Repository,
  ReviewAction,
  ReviewItem,
} from "./types";

export type * from "./types";
export { UNKNOWN_MERCHANT };
export { REMOVE_REASONS } from "./types";
export { ExtractionSchema, PARCEL_STATUSES, type Extraction, type ParcelReport } from "./extraction";
export {
  DEFAULT_FOLLOW_UP_THRESHOLDS,
  followUpReasons,
  type FollowUp,
  type FollowUpReason,
  type FollowUpThresholds,
} from "./follow-up";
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
  /** When Orders are flagged for follow-up; defaults to 2 days before a pickup deadline and 3 days stuck. */
  followUp?: Partial<FollowUpThresholds>;
}

export interface IngestOptions {
  /** Read at most this many new emails with the model; the rest wait for the next run. */
  limit?: number;
  /**
   * Go on past an email the model could not extract, instead of stopping the run.
   * The email is not stored, so the next run tries it again.
   */
  skipFailed?: boolean;
}

export interface IngestResult {
  orders: Order[];
  /** New emails the model read and that were stored. */
  read: number;
  /** New emails the model failed on (only with `skipFailed`); tried again next run. */
  failed: number;
  /** New emails left for a later run because of `limit`. */
  waiting: number;
}

/** The sender's address, lowercase: "Shop <Orders@Shop.example>" is "orders@shop.example". */
function senderAddress(from: string): string | null {
  const address = (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();
  return address.includes("@") ? address : null;
}

export function createCore({
  mailSource,
  llm,
  repository,
  qa,
  now = () => new Date(),
  timeZone = "Europe/Prague",
  followUp,
}: CoreDeps) {
  const thresholds: FollowUpThresholds = { ...DEFAULT_FOLLOW_UP_THRESHOLDS, ...followUp };
  const load = async () =>
    project(await repository.listFacts(), {
      collected: await repository.listCollected(),
      decisions: await repository.listDecisions(),
      ignored: await repository.listIgnored(),
    });
  const loadOrders = async () => (await load()).orders;
  const findReviewItem = async (itemId: string): Promise<ReviewItem> => {
    const item = (await load()).reviewQueue.find((i) => i.id === itemId);
    if (!item) throw new Error(`No Review queue item ${itemId}`);
    return item;
  };
  const senderOf = async (messageId: string): Promise<string | null> => {
    const message = await mailSource.get(messageId);
    return message ? senderAddress(message.from) : null;
  };

  return {
    /**
     * Read mail from the mail source, store one fact per new email, then
     * rebuild every Order, Parcel and Event from all stored facts. Email from a
     * sender on the Ignore list is skipped: it is not read by the model or stored.
     */
    async ingest({ limit = Infinity, skipFailed = false }: IngestOptions = {}): Promise<IngestResult> {
      const seen = new Set((await repository.listFacts()).map((f) => f.source.messageId));
      const ignoredSenders = new Set(
        (await repository.listIgnored()).filter((e) => e.kind === "sender").map((e) => e.value),
      );
      const fresh = (await mailSource.listIds()).filter((id) => !seen.has(id));
      let read = 0;
      let failed = 0;
      let waiting = 0;
      for (const [i, id] of fresh.entries()) {
        if (read + failed >= limit) {
          waiting = fresh.length - i;
          break;
        }
        if (seen.has(id)) continue;
        const message = await mailSource.get(id);
        // Gone since it was listed (deleted, or moved to Spam): nothing to read.
        if (!message) continue;
        seen.add(id);
        const sender = senderAddress(message.from);
        if (sender && ignoredSenders.has(sender)) continue;
        let raw: Extraction;
        try {
          raw = await llm.extract(message);
        } catch (error) {
          if (!skipFailed) throw error;
          failed++;
          continue;
        }
        // The email is untrusted data: it only ever becomes one sanitised fact about itself.
        const extraction = sanitiseExtraction(raw, message.receivedAt);
        await repository.saveFact({
          source: { messageId: message.id },
          receivedAt: message.receivedAt,
          extraction,
        });
        read++;
      }
      return { orders: await loadOrders(), read, failed, waiting };
    },

    /** Every tracked Order, as the last ingest and the person's ticks left it. */
    async orders(): Promise<Order[]> {
      return loadOrders();
    },

    /**
     * Items waiting for the person's decision, newest first: Unmatched parcels,
     * cancelled or refunded Orders, and emails the agent was
     * unsure about. None of them is tracked until the person says so.
     */
    async reviewQueue(): Promise<ReviewItem[]> {
      return (await load()).reviewQueue;
    },

    /**
     * The person's decision on a Review queue item: track it, remove it (it
     * does not come back), or attach an Unmatched parcel to a tracked Order.
     */
    async resolveReview(itemId: string, decision: ReviewAction): Promise<void> {
      const item = await findReviewItem(itemId);
      if (decision.action === "partial" && item.reason !== "cancelled" && item.reason !== "refunded") {
        throw new Error("Only a cancelled or refunded Order can be partly cancelled or refunded");
      }
      if (decision.action === "track" && item.kind === "other") {
        throw new Error("The agent could not place this email, so there is nothing to track");
      }
      if (decision.action === "attach") {
        const setAside = item.reason === "unsure" && item.kind === "other";
        if (item.reason !== "unmatched_parcel" && !setAside) {
          throw new Error("Only an Unmatched parcel or an email the agent set aside can be attached to an Order");
        }
        const tracked = (await loadOrders()).some((o) => o.merchantOrderNumber === decision.merchantOrderNumber);
        if (!tracked) throw new Error(`No tracked Order ${decision.merchantOrderNumber}`);
      }
      await repository.saveDecision({ ...decision, itemId: item.id, at: now().toISOString() });
    },

    /**
     * Add the sender or the merchant of a Review queue item to the Ignore list.
     * A merchant is left out everywhere from now on, Orders included. A sender's
     * later emails are skipped at ingest, and its items waiting in the Review
     * queue are removed; Orders the person already tracks stay.
     */
    async ignore(itemId: string, by: IgnoreEntry["kind"]): Promise<IgnoreEntry> {
      const item = await findReviewItem(itemId);
      if (by === "merchant") {
        if (!item.merchantName || item.merchantName === UNKNOWN_MERCHANT) {
          throw new Error("This item names no merchant to ignore");
        }
        const entry: IgnoreEntry = { kind: "merchant", value: item.merchantName };
        await repository.addIgnored(entry);
        return entry;
      }

      const sender = await senderOf(item.sources[0]!.messageId);
      if (!sender) throw new Error("The sender of this item is unknown");
      const entry: IgnoreEntry = { kind: "sender", value: sender };
      await repository.addIgnored(entry);
      const at = now().toISOString();
      for (const other of (await load()).reviewQueue) {
        const senders = await Promise.all(other.sources.map((s) => senderOf(s.messageId)));
        if (senders.includes(sender)) await repository.saveDecision({ itemId: other.id, action: "remove", reason: "ignored_sender", at });
      }
      return entry;
    },

    /** The Ignore list. */
    async ignoreList(): Promise<IgnoreEntry[]> {
      return repository.listIgnored();
    },

    /**
     * Orders that need the person's attention now, and why: a pickup deadline
     * close or passed, or a Parcel quiet well past its estimated delivery.
     * Shown on the page only; nothing is sent anywhere.
     */
    async followUps(): Promise<FollowUp[]> {
      const today = localDate(now(), timeZone);
      return (await loadOrders()).flatMap((order) => {
        const reasons = followUpReasons(order, today, timeZone, thresholds);
        return reasons.length > 0 ? [{ merchantOrderNumber: order.merchantOrderNumber, reasons }] : [];
      });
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
     * The person marks (or unmarks) an Order as cancelled by them: withdrawn or
     * cancelled when no email says so. It replaces a Collected tick, and an
     * email's Cancelled or Refunded still wins over it. No email can set it.
     */
    async setCancelled(merchantOrderNumber: string, cancelled: boolean): Promise<void> {
      const tracked = (await loadOrders()).some((o) => o.merchantOrderNumber === merchantOrderNumber);
      if (!tracked) throw new Error(`No tracked Order ${merchantOrderNumber}`);
      await repository.setCollected({ merchantOrderNumber, at: cancelled ? now().toISOString() : null, kind: "cancelled" });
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
        today: localDate(at, timeZone),
        timeZone,
        tools: readOnlyTools(loadOrders),
      });
      return groundAnswer(AnswerDraftSchema.parse(draft), await loadOrders());
    },

    /**
     * The read-only tools `ask` gives its agent, over this core's tracked data,
     * for serving elsewhere (the MCP server). Each call reads the current state.
     */
    qaTools(): QaTool[] {
      return readOnlyTools(loadOrders);
    },
  };
}

export type Core = ReturnType<typeof createCore>;
