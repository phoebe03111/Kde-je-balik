import postgres from "postgres";
import type { Extraction } from "../core/extraction";
import type { CollectedMark, Fact, IgnoreEntry, RemoveReason, Repository, ReviewDecision } from "../core/types";

/**
 * The one thing the adapter needs from a Postgres driver: run a parameterised
 * statement and get its rows. Production uses postgres.js (`connectPostgres`);
 * the tests also run the adapter on PGlite, an in-process Postgres.
 */
export interface SqlRunner {
  query<Row = Record<string, unknown>>(text: string, params?: unknown[]): Promise<Row[]>;
}

/** A postgres.js connection as a SqlRunner, plus a way to close it. */
export function connectPostgres(url: string): SqlRunner & { end(): Promise<void> } {
  // Statements are not prepared, so transaction-mode poolers (Neon's -pooler host, PgBouncer) work too.
  const sql = postgres(url, { prepare: false, onnotice: () => {} });
  return {
    query: async <Row>(text: string, params: unknown[] = []) =>
      (await sql.unsafe(text, params as never[])) as unknown as Row[],
    end: () => sql.end(),
  };
}

/**
 * The repository on Postgres (Neon for Demo mode). Tables come from
 * `supabase/migrations`; this class never creates or alters them. It stores the
 * same shapes as the in-memory repository: facts, not Orders (ADR 0001).
 */
export class PostgresRepository implements Repository {
  constructor(private readonly db: SqlRunner) {}

  async saveFact(fact: Fact): Promise<void> {
    // `::text::jsonb`, not `::jsonb`: postgres.js sees a jsonb parameter and
    // JSON-encodes the string again, storing a JSON string instead of an object.
    await this.db.query(
      `insert into facts (message_id, received_at, extraction) values ($1, $2, $3::text::jsonb)
       on conflict (message_id) do update
         set received_at = excluded.received_at, extraction = excluded.extraction`,
      [fact.source.messageId, fact.receivedAt, JSON.stringify(fact.extraction)],
    );
  }

  async listFacts(): Promise<Fact[]> {
    const rows = await this.db.query<{ message_id: string; received_at: string; extraction: Extraction }>(
      "select message_id, received_at, extraction from facts order by seq",
    );
    return rows.map((r) => ({
      source: { messageId: r.message_id },
      receivedAt: r.received_at,
      extraction: r.extraction,
    }));
  }

  async setCollected({ merchantOrderNumber, at, kind = "collected" }: CollectedMark): Promise<void> {
    if (at === null) {
      await this.db.query("delete from collected where merchant_order_number = $1", [merchantOrderNumber]);
      return;
    }
    await this.db.query(
      `insert into collected (merchant_order_number, at, kind) values ($1, $2, $3)
       on conflict (merchant_order_number) do update set at = excluded.at, kind = excluded.kind`,
      [merchantOrderNumber, at, kind],
    );
  }

  async listCollected(): Promise<CollectedMark[]> {
    const rows = await this.db.query<{ merchant_order_number: string; at: string; kind: "collected" | "cancelled" }>(
      "select merchant_order_number, at, kind from collected order by merchant_order_number",
    );
    return rows.map((r) => ({ merchantOrderNumber: r.merchant_order_number, at: r.at, kind: r.kind }));
  }

  async saveDecision(decision: ReviewDecision): Promise<void> {
    await this.db.query(
      `insert into review_decisions (item_id, action, merchant_order_number, reason, at) values ($1, $2, $3, $4, $5)
       on conflict (item_id) do update
         set action = excluded.action,
             merchant_order_number = excluded.merchant_order_number,
             reason = excluded.reason,
             at = excluded.at`,
      [
        decision.itemId,
        decision.action,
        decision.action === "attach" ? decision.merchantOrderNumber : null,
        decision.action === "remove" ? (decision.reason ?? null) : null,
        decision.at,
      ],
    );
  }

  async listDecisions(): Promise<ReviewDecision[]> {
    const rows = await this.db.query<{
      item_id: string;
      action: ReviewDecision["action"];
      merchant_order_number: string | null;
      reason: RemoveReason | null;
      at: string;
    }>("select item_id, action, merchant_order_number, reason, at from review_decisions order by item_id");
    return rows.map((r): ReviewDecision => {
      if (r.action === "attach") {
        return { itemId: r.item_id, action: "attach", merchantOrderNumber: r.merchant_order_number!, at: r.at };
      }
      if (r.action === "remove" && r.reason) return { itemId: r.item_id, action: "remove", reason: r.reason, at: r.at };
      return { itemId: r.item_id, action: r.action, at: r.at };
    });
  }

  async addIgnored(entry: IgnoreEntry): Promise<void> {
    await this.db.query("insert into ignore_list (kind, value) values ($1, $2) on conflict do nothing", [
      entry.kind,
      entry.value,
    ]);
  }

  async listIgnored(): Promise<IgnoreEntry[]> {
    return this.db.query<IgnoreEntry>("select kind, value from ignore_list order by seq");
  }
}
