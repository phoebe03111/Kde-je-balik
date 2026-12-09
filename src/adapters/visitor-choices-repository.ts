import { z } from "zod";
import { REMOVE_REASONS, type CollectedMark, type Fact, type IgnoreEntry, type Repository, type ReviewDecision } from "../core/types";
import { InMemoryRepository } from "./in-memory-repository";

/**
 * Demo mode's per-visitor choices (ticket 30): Collected and cancelled marks,
 * Review queue decisions and the Ignore list. They live in a cookie in the
 * visitor's own browser, so what one visitor does never shows for another,
 * and the shared Demo database holds only facts.
 */
export interface VisitorChoices {
  collected: CollectedMark[];
  decisions: ReviewDecision[];
  ignored: IgnoreEntry[];
}

export const NO_CHOICES: VisitorChoices = { collected: [], decisions: [], ignored: [] };

/** Above this, a cookie value is not ours: browsers keep at most 4096 bytes per cookie. */
const MAX_COOKIE_LENGTH = 4096;

const text = z.string().min(1).max(200);
const at = z.iso.datetime({ offset: true });
const reason = z.enum([...REMOVE_REASONS, "misclassified", "ignored_sender"]);

const ChoicesSchema = z.strictObject({
  collected: z
    .array(z.strictObject({ merchantOrderNumber: text, at, kind: z.enum(["collected", "cancelled"]).optional() }))
    .max(100),
  decisions: z
    .array(
      z.discriminatedUnion("action", [
        z.strictObject({ itemId: text, at, action: z.literal("track") }),
        z.strictObject({ itemId: text, at, action: z.literal("partial") }),
        z.strictObject({ itemId: text, at, action: z.literal("remove"), reason: reason.optional() }),
        z.strictObject({ itemId: text, at, action: z.literal("attach"), merchantOrderNumber: text }),
      ]),
    )
    .max(100),
  ignored: z.array(z.strictObject({ kind: z.enum(["sender", "merchant"]), value: text })).max(50),
});

/** The choices as a cookie value: JSON in base64url, so it needs no escaping. */
export function encodeChoices(choices: VisitorChoices): string {
  return Buffer.from(JSON.stringify(choices)).toString("base64url");
}

/**
 * The choices in a cookie value. A missing, unreadable, tampered or outdated
 * value means no choices: the visitor starts from the full Demo, never an error.
 */
export function decodeChoices(value: string | undefined): VisitorChoices {
  if (!value || value.length > MAX_COOKIE_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return NO_CHOICES;
  try {
    const parsed = ChoicesSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? (parsed.data as VisitorChoices) : NO_CHOICES;
  } catch {
    return NO_CHOICES;
  }
}

/**
 * A repository whose facts are the shared ones and whose choices are one
 * visitor's. Choices behave as in memory; after each change `onChange` gets
 * all of them, to write back to the cookie. Nothing a visitor does reaches
 * the shared repository's choices.
 */
export class VisitorChoicesRepository implements Repository {
  private constructor(
    private readonly shared: Repository,
    private readonly choices: InMemoryRepository,
    private readonly onChange: (choices: VisitorChoices) => void | Promise<void>,
  ) {}

  static async open(
    shared: Repository,
    initial: VisitorChoices,
    onChange: (choices: VisitorChoices) => void | Promise<void>,
  ): Promise<VisitorChoicesRepository> {
    const choices = new InMemoryRepository();
    for (const mark of initial.collected) await choices.setCollected(mark);
    for (const decision of initial.decisions) await choices.saveDecision(decision);
    for (const entry of initial.ignored) await choices.addIgnored(entry);
    return new VisitorChoicesRepository(shared, choices, onChange);
  }

  /** The visitor's choices as they are now. */
  async snapshot(): Promise<VisitorChoices> {
    return {
      collected: await this.choices.listCollected(),
      decisions: await this.choices.listDecisions(),
      ignored: await this.choices.listIgnored(),
    };
  }

  private async changed(): Promise<void> {
    await this.onChange(await this.snapshot());
  }

  saveFact(fact: Fact): Promise<void> {
    return this.shared.saveFact(fact);
  }

  listFacts(): Promise<Fact[]> {
    return this.shared.listFacts();
  }

  async setCollected(mark: CollectedMark): Promise<void> {
    await this.choices.setCollected(mark);
    await this.changed();
  }

  listCollected(): Promise<CollectedMark[]> {
    return this.choices.listCollected();
  }

  async saveDecision(decision: ReviewDecision): Promise<void> {
    await this.choices.saveDecision(decision);
    await this.changed();
  }

  listDecisions(): Promise<ReviewDecision[]> {
    return this.choices.listDecisions();
  }

  async addIgnored(entry: IgnoreEntry): Promise<void> {
    await this.choices.addIgnored(entry);
    await this.changed();
  }

  listIgnored(): Promise<IgnoreEntry[]> {
    return this.choices.listIgnored();
  }
}
