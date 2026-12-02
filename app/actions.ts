"use server";

import { revalidatePath } from "next/cache";
import { MAX_QUESTION_LENGTH, type AskResult } from "../lib/ask-result";
import { canAsk, demoCore } from "../lib/demo-core";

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
 * The search bar. Runs on the server, so the API key never reaches the
 * browser. Only the answer the core grounded in tracked data is sent back.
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

  try {
    const core = await demoCore();
    const answer = await core.ask(q);
    const tracked = new Map((await core.orders()).map((o) => [o.merchantOrderNumber, o]));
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
  } catch (error) {
    // The details stay in the server log; the browser gets a plain message.
    console.error("ask failed", error);
    return { ok: false, question: q, error: "The agent could not answer just now. Please try again." };
  }
}
