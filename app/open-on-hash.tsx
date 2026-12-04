"use client";

import { useEffect } from "react";

/**
 * When the URL's #fragment points at an Order folded inside a <details> (a
 * cancelled or refunded one), open it and scroll there. A Q&A card links to
 * its Order this way; not every browser opens a closed <details> by itself.
 */
export function OpenOnHash() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      const folded = target?.closest("details");
      if (!target || !folded || folded.open) return;
      folded.open = true;
      target.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
