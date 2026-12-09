"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { MAX_QUESTION_LENGTH, type AskResult } from "../lib/ask-result";
import { appCore, appMode } from "../lib/app-core";
import { askDemo, canAsk, demoBudget, demoVisitor } from "../lib/demo-core";
import { personalMailboxCheck } from "../lib/personal-check";
import { askPersonal } from "../lib/personal-core";
import { closedMessage } from "../lib/ask-result";
import { REMOVE_REASONS, type Answer, type ReviewAction } from "../src/core/index";

/**
 * Personal mode's "Check for new mail" button (ticket 28): read the mail since
 * the last ok check, at most MAILBOX_CHECK_LIMIT new emails. Returns a short
 * line for the person when the header line cannot say it: another check is
 * running, or this one failed. The technical error stays in `mailbox_checks`.
 */
export async function checkMail(): Promise<string | null> {
  if (appMode() !== "personal") throw new Error("Only Personal mode reads a mailbox");
  let result;
  try {
    result = await personalMailboxCheck("button");
  } catch {
    // The check could not even be recorded: the database is unreachable.
    return "The check could not start. Try again in a minute.";
  }
  revalidatePath("/");
  if (!result) return "A check is already running.";
  if (result.outcome === "failed") return "The check failed. Try again in a minute; it will read the same days.";
  return null;
}

/** The Collected tick. The core refuses an Order it does not track. */
export async function setCollected(merchantOrderNumber: string, collected: boolean): Promise<void> {
  if (typeof merchantOrderNumber !== "string" || typeof collected !== "boolean") {
    throw new Error("Invalid Collected tick");
  }
  const core = await appCore();
  await core.setCollected(merchantOrderNumber, collected);
  revalidatePath("/");
}

/** The person marks an Order cancelled by them, or unmarks it (ticket 20). */
export async function setCancelled(merchantOrderNumber: string, cancelled: boolean): Promise<void> {
  if (typeof merchantOrderNumber !== "string" || typeof cancelled !== "boolean") {
    throw new Error("Invalid cancellation mark");
  }
  const core = await appCore();
  await core.setCancelled(merchantOrderNumber, cancelled);
  revalidatePath("/");
}

/**
 * The person's decision on a Review queue item. The core checks the item is
 * in the queue and that an attach target is a tracked Order.
 */
export async function resolveReview(itemId: string, decision: ReviewAction): Promise<void> {
  if (typeof itemId !== "string" || !isReviewAction(decision)) throw new Error("Invalid review decision");
  const core = await appCore();
  await core.resolveReview(itemId, cleanReviewAction(decision));
  revalidatePath("/");
}

/** Add a Review queue item's sender or merchant to the Ignore list. */
export async function ignore(itemId: string, by: "sender" | "merchant"): Promise<void> {
  if (typeof itemId !== "string" || (by !== "sender" && by !== "merchant")) throw new Error("Invalid ignore");
  const core = await appCore();
  await core.ignore(itemId, by);
  revalidatePath("/");
}

/**
 * Demo mode: each question counts against the visitor's daily limit and the
 * monthly spend cap before it reaches the model.
 */
async function askDemoWithinLimits(q: string): Promise<{ answer?: Answer; error?: unknown; closed?: string }> {
  const budget = demoBudget();
  const admission = await budget.admit(demoVisitor(await headers()));
  if (!admission.ok) return { closed: closedMessage(admission.reason) };
  const { answer, error, usage } = await askDemo(q);
  // Refresh the page with the answer, so it shows how many questions are left today.
  revalidatePath("/");
  try {
    await budget.settle(admission.ticket, usage);
  } catch (settleError) {
    // The reserved estimate stays counted; the answer still goes back.
    console.error("could not record Q&A usage", settleError);
  }
  return { answer, error };
}

/** Only the fields of a decision, so nothing else the browser sent is stored. */
function cleanReviewAction(decision: ReviewAction): ReviewAction {
  if (decision.action === "attach") return { action: "attach", merchantOrderNumber: decision.merchantOrderNumber };
  if (decision.action === "remove" && decision.reason) return { action: "remove", reason: decision.reason };
  return { action: decision.action };
}

/**
 * Server actions take any value from the browser: accept only the three decision
 * shapes. A remove reason must be one the person can pick, or `misclassified`
 * from its own button (`ignored_sender` is the core's own).
 */
function isReviewAction(value: unknown): value is ReviewAction {
  if (typeof value !== "object" || value === null) return false;
  const { action, merchantOrderNumber, reason } = value as Record<string, unknown>;
  if (action === "track" || action === "partial") return true;
  if (action === "remove") {
    return reason === undefined || reason === "misclassified" || (REMOVE_REASONS as readonly unknown[]).includes(reason);
  }
  return action === "attach" && typeof merchantOrderNumber === "string";
}

/**
 * The search bar. Runs on the server, so the API key never reaches the
 * browser. Only the answer the core grounded in tracked data is sent back.
 * In Demo mode each question first passes the visitor and spend limits.
 */
export async function askQuestion(question: string): Promise<AskResult> {
  const q = typeof question === "string" ? question.trim() : "";
  if (!q) return { ok: false, question: q, error: "Type a question first." };
  if (q.length > MAX_QUESTION_LENGTH) {
    return { ok: false, question: q, error: `Questions can be up to ${MAX_QUESTION_LENGTH} characters.` };
  }
  if (!canAsk()) {
    return { ok: false, question: q, error: "Search is switched off: the server has no API key." };
  }

  const { answer, error, closed } = appMode() === "personal" ? await askPersonal(q) : await askDemoWithinLimits(q);
  if (closed) return { ok: false, question: q, error: closed, closed: true };
  if (!answer) {
    // The details stay in the server log; the browser gets a plain message.
    console.error("ask failed", error);
    return { ok: false, question: q, error: "The agent could not answer just now. Please try again." };
  }

  const tracked = new Map((await (await appCore()).orders()).map((o) => [o.merchantOrderNumber, o]));
  return {
    ok: true,
    question: q,
    kind: answer.kind,
    message: answer.message,
    orders: answer.orders.map((o) => ({
      merchantName: o.merchantName,
      merchantOrderNumber: o.merchantOrderNumber,
      items:
        tracked
          .get(o.merchantOrderNumber)
          ?.items.map((i) => (i.quantity > 1 ? `${i.nameEnglish} (×${i.quantity})` : i.nameEnglish)) ?? o.items,
      status: o.status,
      deadline: o.deadline,
    })),
  };
}
