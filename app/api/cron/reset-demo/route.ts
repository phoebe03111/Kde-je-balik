import { appMode } from "../../../../lib/app-core";
import { resetDemo } from "../../../../lib/demo-core";
import { isAuthorizedCron } from "../../../../lib/demo-reset";

/** Vercel Cron calls this every night (see vercel.json) to put Demo mode back to the seeded corpus. */
export async function GET(request: Request): Promise<Response> {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  // The reset clears ticks and Review decisions: never on the person's own data.
  if (appMode() !== "demo") return new Response("Not found", { status: 404 });
  await resetDemo();
  return Response.json({ reset: true });
}
