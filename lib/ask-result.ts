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
  | { ok: false; question: string; error: string };

/** The anchor of an Order's card in the list, so an answer can link to it. */
export function orderAnchor(merchantOrderNumber: string): string {
  return `order-${merchantOrderNumber.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}
