"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { MAX_QUESTION_LENGTH, type AskResult } from "../lib/ask-result";
import { askDemo, canAsk, demoBudget, demoCore, demoVisitor } from "../lib/demo-core";
import { closedMessage } from "../lib/ask-result";
import type { ReviewAction } from "../src/core/index";

/** The Collected tick. The core refuses an Order it does not track. */
export async function setCollected(merchantOrderNumber: string, collected: boolean): Promise<void> {
  if (typeof merchantOrderNumber !== "string" || typeof collected !== "boolean") {
    throw new Error("Invalid Collected tick");
  }
  const core = await demoCore();
  await core.setCollected(merchantOrderNumber, collected);
  revalidatePath("/");
}

/**
 * The person's decision on a Review queue item. The core checks the item is
 * in the queue and that an attach target is a tracked Order.
 */
export async function resolveReview(itemId: string, decision: ReviewAction): Promise<void> {
  if (typeof itemId !== "string" || !isReviewAction(decision)) throw new Error("Invalid review decision");
  const core = await demoCore();
  await core.resolveReview(itemId, decision);
  revalidatePath("/");
}

/** Add a Review queue item's sender or merchant to the Ignore list. */
export async function ignore(itemId: string, by: "sender" | "merchant"): Promise<void> {
  if (typeof itemId !== "string" || (by !== "sender" && by !== "merchant")) throw new Error("Invalid ignore");
  const core = await demoCore();
  await core.ignore(itemId, by);
  revalidatePath("/");
}

/** Server actions take any value from the browser: accept only the three decision shapes. */
function isReviewAction(value: unknown): value is ReviewAction {
  if (typeof value !== "object" || value === null) return false;
  const { action, merchantOrderNumber } = value as Record<string, unknown>;
  if (action === "track" || action === "remove") return true;
  return action === "attach" && typeof merchantOrderNumber === "string";
}

/**
 * The search bar. Runs on the server, so the API key never reaches the
 * browser. Only the answer the core grounded in tracked data is sent back.
 * Each question counts against the visitor's daily limit and the monthly
 * spend cap before it reaches the model.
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

  const budget = demoBudget();
  const admission = await budget.admit(demoVisitor(await headers()));
  if (!admission.ok) return { ok: false, question: q, error: closedMessage(admission.reason), closed: true };

  const { answer, error, usage } = await askDemo(q);
  // Refresh the page with the answer, so it shows how many questions are left today.
  revalidatePath("/");
  try {
    await budget.settle(admission.ticket, usage);
  } catch (settleError) {
    // The reserved estimate stays counted; the answer still goes back.
    console.error("could not record Q&A usage", settleError);
  }
  if (!answer) {
    // The details stay in the server log; the browser gets a plain message.
    console.error("ask failed", error);
    return { ok: false, question: q, error: "The agent could not answer just now. Please try again." };
  }

  const tracked = new Map((await (await demoCore()).orders()).map((o) => [o.merchantOrderNumber, o]));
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
