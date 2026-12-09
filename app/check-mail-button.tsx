"use client";

import { useState, useTransition } from "react";
import { checkMail } from "./actions";

/** Personal mode's one header action: read new mail now (ticket 28). Each new email costs one extraction. */
export function CheckMailButton() {
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  const check = () =>
    startTransition(async () => {
      setNote(null);
      try {
        setNote(await checkMail());
      } catch {
        setNote("That did not work. Reload the page and try again.");
      }
    });

  return (
    <div className="check-mail">
      <button type="button" className="button button-small" disabled={pending} aria-busy={pending} onClick={check}>
        {pending ? "Checking…" : "Check for new mail"}
      </button>
      {note && (
        <p className="check-status check-attention" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
