import type { Answer } from "../src/core/index";

/** Longer questions are refused before they reach the model. */
export const MAX_QUESTION_LENGTH = 300;

/** One Order in an answer, as the list shows it: Item names in English. */
export interface AnsweredOrder {
  merchantName: string;
  merchantOrderNumber: string;
  items: string[];
  status: Answer["orders"][number]["status"];
  deadline: string | null;
}

/** What the search bar gets back from the server: the grounded answer, or a plain error. */
export type AskResult =
  | { ok: true; question: string; kind: Answer["kind"]; message: string; orders: AnsweredOrder[] }
  /** `closed`: a Demo limit was reached, so the search bar switches off. */
  | { ok: false; question: string; error: string; closed?: boolean };

/** Whether the search bar can be used, and if not, what the page says instead. */
/** `questionsLeftToday` is null where no daily limit applies (Personal mode). */
export type AskAvailability = { enabled: true; questionsLeftToday: number | null } | { enabled: false; message: string };

/** What the page says when a Demo limit stops questions. */
export function closedMessage(reason: "visitor_limit" | "budget_spent"): string {
  return reason === "budget_spent"
    ? "This month's budget for demo questions is used up, so search is switched off until the 1st of next month. Everything else on the page still works."
    : "You have used today's demo questions. Search comes back tomorrow; everything else on the page still works.";
}

/** The anchor of an Order's card in the list, so an answer can link to it. */
export function orderAnchor(merchantOrderNumber: string): string {
  return `order-${merchantOrderNumber.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}
