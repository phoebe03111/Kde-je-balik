import type { Repository } from "../core/types";
import { InMemoryRepository } from "./in-memory-repository";
import { connectPostgres, PostgresRepository, type SqlRunner } from "./postgres-repository";

// One connection pool per database URL per process, kept on globalThis so
// Next.js dev-mode reloads do not open a new pool each time.
const pools = globalThis as typeof globalThis & { __kdeJeBalikPools?: Map<string, SqlRunner> };

/**
 * The repository the environment asks for:
 * - `REPOSITORY=memory` (the default): in memory, gone when the process exits.
 * - `REPOSITORY=postgres` with `DATABASE_URL`: any Postgres (Neon for Demo),
 *   migrated from `supabase/migrations` beforehand (see docs/database-setup.md).
 */
export function repositoryFromEnv(env: Record<string, string | undefined> = process.env): Repository {
  const kind = env.REPOSITORY ?? "memory";
  if (kind === "memory") return new InMemoryRepository();
  if (kind === "postgres") {
    const url = env.DATABASE_URL;
    if (!url) throw new Error("REPOSITORY=postgres needs DATABASE_URL");
    pools.__kdeJeBalikPools ??= new Map();
    let db = pools.__kdeJeBalikPools.get(url);
    if (!db) {
      db = connectPostgres(url);
      pools.__kdeJeBalikPools.set(url, db);
    }
    return new PostgresRepository(db);
  }
  throw new Error(`Unknown REPOSITORY "${kind}": use "memory" or "postgres"`);
}
