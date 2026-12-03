/**
 * Apply one migration file to the database in DATABASE_URL, in a transaction:
 * either all of it applies or none of it does. Apply each file once, oldest
 * first; there is no record of which files ran (see docs/database-setup.md).
 *
 *   pnpm db:migrate supabase/migrations/20261203000000_qa_usage.sql
 *   pnpm db:migrate --personal <file>   the same, on Personal mode's database (PERSONAL_DATABASE_URL)
 */
import { readFileSync } from "node:fs";
import postgres from "postgres";

const personal = process.argv.includes("--personal");
const file = process.argv.slice(2).find((a) => a !== "--personal");
if (!file) throw new Error("Usage: pnpm db:migrate [--personal] <migration.sql>");
const variable = personal ? "PERSONAL_DATABASE_URL" : "DATABASE_URL";
const url = process.env[variable];
if (!url) throw new Error(`${variable} is not set (put it in .env.local)`);

const sql = postgres(url, { prepare: false, onnotice: () => {} });
try {
  await sql.begin((tx) => tx.unsafe(readFileSync(file, "utf8")));
  console.log(`Applied ${file}`);
} finally {
  await sql.end();
}
