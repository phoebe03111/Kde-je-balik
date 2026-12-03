/**
 * Apply one migration file to the database in DATABASE_URL, in a transaction:
 * either all of it applies or none of it does. Apply each file once, oldest
 * first; there is no record of which files ran (see docs/database-setup.md).
 *
 *   pnpm db:migrate supabase/migrations/20261203000000_qa_usage.sql
 */
import { readFileSync } from "node:fs";
import postgres from "postgres";

const file = process.argv[2];
if (!file) throw new Error("Usage: pnpm db:migrate <migration.sql>");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (put it in .env.local)");

const sql = postgres(url, { prepare: false, onnotice: () => {} });
try {
  await sql.begin((tx) => tx.unsafe(readFileSync(file, "utf8")));
  console.log(`Applied ${file}`);
} finally {
  await sql.end();
}
