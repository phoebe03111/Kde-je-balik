"use client";

import { useId, useState, useTransition } from "react";
import { MAX_QUESTION_LENGTH, orderAnchor, type AskAvailability, type AskResult } from "../lib/ask-result";
import { formatDate } from "../lib/format";
import { askQuestion } from "./actions";

/**
 * Demo mode: one example per kind of reply on the invented mailbox (an answer,
 * a clarifying question, not found, a refusal). Personal mode: questions that
 * fit anyone's mailbox, since the Demo's items are not in it.
 */
const EXAMPLES: Record<"demo" | "personal", string[]> = {
  demo: ["Where is my hair mask?", "When will my order arrive?", "Where is my coffee machine?", "Cancel my book order"],
  personal: ["What is waiting for me to pick up?", "What is still on its way?", "What did I order recently?"],
};

const HEADINGS: Record<Extract<AskResult, { ok: true }>["kind"], string> = {
  answer: "Answer",
  clarify: "Which one do you mean?",
  not_found: "Not found",
  refused: "Can't do that",
};

/** The search bar: asks the Q&A agent on the server and shows its grounded answer. */
export function AskBox({ availability, mode }: { availability: AskAvailability; mode: "demo" | "personal" }) {
  const inputId = useId();
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AskResult | null>(null);
  const [asking, setAsking] = useState("");
  const [pending, startTransition] = useTransition();
  // A limit reached while asking switches the bar off without a reload.
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  const enabled = availability.enabled && !closedMessage;
  // Counted on the server: asking refreshes the page, which brings the new number.
  const left = availability.enabled ? availability.questionsLeftToday : null;
  const offMessage = closedMessage ?? (availability.enabled ? null : availability.message);

  function ask(text: string) {
    const q = text.trim();
    if (!q || pending) return;
    setQuestion(q);
    setAsking(q);
    startTransition(async () => {
      try {
        const answer = await askQuestion(q);
        if (!answer.ok && answer.closed) setClosedMessage(answer.error);
        setResult(answer);
      } catch {
        // The server action itself failed to reach the server.
        setResult({ ok: false, question: q, error: "Could not reach the server. Check your connection and try again." });
      }
    });
  }

  return (
    <section className="card ask" aria-label="Ask about a parcel">
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor={inputId} className="ask-label">
          Ask about any parcel
        </label>
        <div className="ask-row">
          <input
            id={inputId}
            type="search"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={MAX_QUESTION_LENGTH}
            placeholder={`e.g. ${EXAMPLES[mode][0]}`}
            disabled={!enabled}
            autoComplete="off"
          />
          <button type="submit" className="button" disabled={!enabled || pending || !question.trim()}>
            {pending ? "Asking…" : "Ask"}
          </button>
        </div>
      </form>

      {enabled ? (
        <div className="chips">
          {EXAMPLES[mode].map((text) => (
            <button key={text} type="button" className="chip" disabled={pending} onClick={() => ask(text)}>
              {text}
            </button>
          ))}
          {left !== null && (
            <span className="small muted">
              {left} demo {left === 1 ? "question" : "questions"} left today
            </span>
          )}
        </div>
      ) : (
        <p className="small muted ask-off" role="status">{offMessage}</p>
      )}

      <div aria-live="polite" aria-busy={pending}>
        {pending ? (
          <div className="answer answer-pending">
            <div className="asked">You asked: {asking}</div>
            <div>Looking through your tracked orders…</div>
          </div>
        ) : (
          result && <AnswerCard result={result} />
        )}
      </div>
    </section>
  );
}

function AnswerCard({ result }: { result: AskResult }) {
  if (!result.ok) {
    return (
      <div className="answer answer-error" role="alert">
        {result.question && <div className="asked">You asked: {result.question}</div>}
        <div>{result.error}</div>
      </div>
    );
  }

  return (
    <div className={`answer answer-${result.kind.replace("_", "-")}`}>
      <div className="asked">You asked: {result.question}</div>
      <div className="answer-kind">{HEADINGS[result.kind]}</div>
      <p className="answer-message">{result.message}</p>
      {result.orders.length > 0 && (
        <ul className="answer-orders">
          {result.orders.map((o) => (
            <li key={o.merchantOrderNumber}>
              <a href={`#${orderAnchor(o.merchantOrderNumber)}`} className="answer-order">
                <span className="answer-order-what">
                  <strong>{o.merchantName}</strong>
                  <span className="small">{o.items.join(", ")}</span>
                </span>
                <span className="answer-order-status">
                  <span className={`pill pill-${o.status.toLowerCase().replaceAll(" ", "-")}`}>{o.status}</span>
                  {o.deadline && <span className="small">Collect by {formatDate(o.deadline)}</span>}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
