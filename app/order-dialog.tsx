"use client";

import { useRef, type ReactNode } from "react";

/**
 * Makes a whole Order row open its details in a modal. The button stretches
 * over the row; the dialog closes on Escape, the close button, or a click on
 * the backdrop.
 */
export function OrderDialog({ titleId, children }: { titleId: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        className="row-open"
        aria-haspopup="dialog"
        aria-describedby={titleId}
        onClick={() => dialog.current?.showModal()}
      >
        <span className="visually-hidden">Show details</span>
      </button>
      <dialog
        ref={dialog}
        className="order-dialog"
        aria-labelledby={`${titleId}-dialog`}
        onClick={(e) => {
          // A click on the backdrop lands on the dialog element itself.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="dialog-inner">
          <form method="dialog" className="dialog-close-form">
            <button className="dialog-close" aria-label="Close">
              <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </form>
          {children}
        </div>
      </dialog>
    </>
  );
}
