"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { MAX_QUESTION_LENGTH, orderAnchor, type AnsweredOrder, type AskAvailability, type AskResult } from "../lib/ask-result";
import { formatDate } from "../lib/format";
import { displayStatus, statusTone } from "../lib/status-display";
import { askQuestion } from "./actions";
import { ItemsTitle } from "./items-title";
import { Mascot, type Mood } from "./mascot";
import { ParcelArt } from "./parcel-art";

/**
 * Demo mode: one example per kind of reply on the invented mailbox (an answer,
 * a clarifying question, not found, a refusal). Personal mode: questions that
 * fit anyone's mailbox, since the Demo's items are not in it.
 */
const EXAMPLES: Record<"demo" | "personal", string[]> = {
  demo: ["Where is my hair mask?", "When will my order arrive?", "Where is my coffee machine?", "Cancel my book order"],
  personal: ["What is waiting for me to pick up?", "What is still on its way?", "What did I order recently?"],
};

type Kind = Extract<AskResult, { ok: true }>["kind"];

/** Balík's face for each kind of reply. */
const MOODS: Record<Kind, Mood> = {
  answer: "happy",
  clarify: "curious",
  not_found: "sorry",
  refused: "polite",
};

/** A short lead-in before the reply, so the kind of reply is clear at a glance. */
const LEAD: Record<Kind, string | null> = {
  answer: null,
  clarify: "Which one do you mean?",
  not_found: "I couldn't find that.",
  refused: "I can't do that.",
};

/** One question and, once it is back, its reply. */
export interface Exchange {
  id: number;
  question: string;
  result: AskResult | null;
}

/** The chat with Balík: asks the Q&A agent on the server and shows its grounded answer. */
export function AskBox({ availability, mode }: { availability: AskAvailability; mode: "demo" | "personal" }) {
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [pending, startTransition] = useTransition();
  // A limit reached while asking switches the chat off without a reload.
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  const nextId = useRef(0);
  const enabled = availability.enabled && !closedMessage;
  // Counted on the server: asking refreshes the page, which brings the new number.
  const left = availability.enabled ? availability.questionsLeftToday : null;
  const offMessage = closedMessage ?? (availability.enabled ? null : availability.message);

  function ask(text: string) {
    const q = text.trim();
    if (!q || pending) return;
    const id = nextId.current++;
    setExchanges((list) => [...list, { id, question: q, result: null }]);
    const settle = (result: AskResult) => setExchanges((list) => list.map((x) => (x.id === id ? { ...x, result } : x)));
    startTransition(async () => {
      try {
        const answer = await askQuestion(q);
        if (!answer.ok && answer.closed) setClosedMessage(answer.error);
        settle(answer);
      } catch {
        // The server action itself failed to reach the server.
        settle({ ok: false, question: q, error: "Could not reach the server. Check your connection and try again." });
      }
    });
  }

  const [open, setOpen] = useState(false);
  // "Ask me!" next to Balík on a first visit in this tab, until the chat is opened.
  const [hint, setHint] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (sessionStorage.getItem("balik-hint-seen")) return;
    setHint(true);
    const timer = setTimeout(() => setHint(false), 7000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    sessionStorage.setItem("balik-hint-seen", "1");
    setHint(false);
    panel.current?.querySelector<HTMLInputElement>(".composer input:not(:disabled)")?.focus();
  }, [open]);

  // A click outside the chat closes it; focus stays with what was clicked. The
  // press must start outside too, so selecting text past the edge, or the click
  // an answer's card sends to its Order row, does not close it. An Order's details
  // lie on top of the chat: closing them leaves the chat as it was.
  useEffect(() => {
    if (!open) return;
    const isOutside = (e: Event) => {
      const path = e.composedPath();
      if (path.some((el) => el instanceof HTMLDialogElement)) return false;
      return !path.includes(panel.current!) && !path.includes(launcher.current!);
    };
    let pressedOutside = false;
    const onPress = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onClick = (e: MouseEvent) => {
      if (pressedOutside && isOutside(e)) setOpen(false);
      pressedOutside = false;
    };
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("click", onClick);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    launcher.current?.focus();
  };

  return (
    <div className="balik">
      <div
        ref={panel}
        id={panelId}
        className="balik-panel"
        role="dialog"
        aria-label="Chat with Balík"
        hidden={!open}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      >
        <div className="balik-head">
          <p>
            <strong>Balík</strong>
            <span className="meta">Reads your parcel emails, never changes anything</span>
          </p>
          <button type="button" className="dialog-close" aria-label="Close chat" onClick={close}>
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>
        <ChatView
          exchanges={exchanges}
          examples={EXAMPLES[mode]}
          enabled={enabled}
          pending={pending}
          left={left}
          offMessage={offMessage}
          onAsk={ask}
          onClear={() => setExchanges([])}
        />
      </div>

      {hint && !open && (
        <p className="balik-hint" aria-hidden="true">
          Ask me!
        </p>
      )}
      <button
        ref={launcher}
        type="button"
        className={open ? "balik-launcher is-open" : "balik-launcher"}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close chat with Balík" : "Ask Balík about a parcel"}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Mascot mood={pending ? "thinking" : enabled ? "hello" : "sleeping"} size={52} />
      </button>
    </div>
  );
}

/** The chat as it looks, given its state. Kept apart from the asking so every state can be shown on its own. */
export function ChatView({
  exchanges,
  examples,
  enabled,
  pending,
  left,
  offMessage,
  onAsk,
  onClear,
}: {
  exchanges: Exchange[];
  examples: string[];
  enabled: boolean;
  pending: boolean;
  left: number | null;
  offMessage: string | null;
  onAsk: (question: string) => void;
  onClear: () => void;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);

  // Keep the newest message in view as the chat grows.
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [exchanges]);

  const send = (text: string) => {
    if (!text.trim() || pending || !enabled) return;
    onAsk(text);
    setDraft("");
  };

  return (
    <section className="chat" aria-label="Ask Balík about a parcel">
      <div className="chat-log" ref={log} role="log" aria-live="polite" aria-busy={pending}>
        <div className="msg msg-bot">
          <Mascot mood={enabled ? "hello" : "sleeping"} />
          <div className="bubble">
            {enabled ? (
              <p>
                Ahoj! I&rsquo;m <strong>Balík</strong>. Ask me where any of your parcels is.
              </p>
            ) : (
              <p>{offMessage}</p>
            )}
          </div>
        </div>

        {exchanges.map((x) => (
          <div key={x.id} className="exchange">
            <div className="msg msg-me">
              <p className="bubble bubble-me">{x.question}</p>
            </div>
            {x.result === null ? (
              <div className="msg msg-bot">
                <Mascot mood="thinking" />
                <div className="bubble bubble-thinking">
                  <span className="visually-hidden">Looking through your tracked orders…</span>
                  <span className="typing" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              </div>
            ) : (
              <Reply result={x.result} />
            )}
          </div>
        ))}
      </div>

      {enabled && (
        <div className="chat-suggestions">
          {examples.map((text) => (
            <button key={text} type="button" className="chip" disabled={pending} onClick={() => send(text)}>
              {text}
            </button>
          ))}
        </div>
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <label htmlFor={inputId} className="visually-hidden">
          Ask Balík about any parcel
        </label>
        <input
          id={inputId}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder={enabled ? `Try “${examples[0]}”` : "Balík is resting"}
          disabled={!enabled}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button type="submit" className="send" disabled={!enabled || pending || !draft.trim()} aria-label={pending ? "Asking…" : "Ask"}>
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="M10 16V4M4.5 9.5 10 4l5.5 5.5" />
          </svg>
        </button>
      </form>

      {(left !== null || exchanges.length > 0) && (
        <div className="chat-foot">
          {left !== null && (
            <span>
              {left} {left === 1 ? "question" : "questions"} left today
            </span>
          )}
          {exchanges.length > 0 && !pending && (
            <button type="button" className="link-button" onClick={onClear}>
              Clear chat
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Reply({ result }: { result: AskResult }) {
  if (!result.ok) {
    return (
      <div className="msg msg-bot">
        <Mascot mood="dizzy" />
        <div className="bubble bubble-error" role="alert">
          <p>{result.error}</p>
        </div>
      </div>
    );
  }

  const lead = LEAD[result.kind];
  return (
    <div className="msg msg-bot">
      <Mascot mood={MOODS[result.kind]} />
      <div className={`bubble bubble-${result.kind.replace("_", "-")}`}>
        {lead && <p className="bubble-lead">{lead}</p>}
        <p className="bubble-text">{result.message}</p>
        {result.orders.length > 0 && (
          <ul className="reply-orders">
            {result.orders.map((o) => (
              <li key={o.merchantOrderNumber}>
                <OrderChip order={o} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** An Order in a reply. It opens that Order's details, the same as clicking its row. */
function OrderChip({ order }: { order: AnsweredOrder }) {
  const anchor = orderAnchor(order.merchantOrderNumber);
  return (
    <a
      href={`#${anchor}`}
      className="reply-order"
      onClick={(e) => {
        const row = document.getElementById(anchor);
        const open = row?.querySelector<HTMLButtonElement>(".row-open");
        if (!row || !open) return; // Fall back to the plain link.
        e.preventDefault();
        row.closest("details")?.setAttribute("open", "");
        history.replaceState(null, "", `#${anchor}`);
        row.scrollIntoView({ block: "center", behavior: "smooth" });
        open.click();
      }}
    >
      <ParcelArt status={order.status} size={36} />
      <span className="reply-order-what">
        <strong>{order.items.length > 0 ? <ItemsTitle items={order.items} /> : order.merchantName}</strong>
        <span className="meta">{order.merchantName}</span>
      </span>
      <span className="reply-order-status">
        <span className={`status status-${statusTone(order.status)}`}>
          <span className="dot" aria-hidden="true" />
          <span className="status-label">{displayStatus(order.status)}</span>
        </span>
        {order.deadline && <span className="deadline">Collect by {formatDate(order.deadline)}</span>}
      </span>
    </a>
  );
}
