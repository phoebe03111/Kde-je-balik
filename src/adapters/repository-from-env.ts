import type { Repository } from "../core/types";
import { InMemoryRepository } from "./in-memory-repository";
import { connectPostgres, PostgresRepository } from "./postgres-repository";

// One connection pool per database URL per process, kept on globalThis so
// Next.js dev-mode reloads do not open a new pool each time.
type Pool = ReturnType<typeof connectPostgres>;
const pools = globalThis as typeof globalThis & { __kdeJeBalikPools?: Map<string, Pool> };

type Env = Record<string, string | undefined>;

/**
 * The Postgres connection the environment asks for, or null when it asks for
 * memory. Shared by the repository and anything else that stores in the same
 * database (Demo mode's Q&A usage).
 */
export function sqlFromEnv(env: Env = process.env): Pool | null {
  const kind = env.REPOSITORY ?? "memory";
  if (kind === "memory") return null;
  if (kind !== "postgres") throw new Error(`Unknown REPOSITORY "${kind}": use "memory" or "postgres"`);
  const url = env.DATABASE_URL;
  if (!url) throw new Error("REPOSITORY=postgres needs DATABASE_URL");
  pools.__kdeJeBalikPools ??= new Map();
  let db = pools.__kdeJeBalikPools.get(url);
  if (!db) {
    db = connectPostgres(url);
    pools.__kdeJeBalikPools.set(url, db);
  }
  return db;
}

/**
 * The repository the environment asks for:
 * - `REPOSITORY=memory` (the default): in memory, gone when the process exits.
 * - `REPOSITORY=postgres` with `DATABASE_URL`: any Postgres (Neon for Demo),
 *   migrated from `supabase/migrations` beforehand (see docs/database-setup.md).
 */
export function repositoryFromEnv(env: Env = process.env): Repository {
  const db = sqlFromEnv(env);
  return db ? new PostgresRepository(db) : new InMemoryRepository();
}
