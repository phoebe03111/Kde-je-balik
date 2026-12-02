# Design reference

`prototype.dc.html` is the UI prototype made in Claude Design (artifact "Kde je balík?", file `Main.dc.html`). It is the visual reference for ticket 06 and later UI tickets. Sample data only.

Read it as a design spec, not as code to run or copy:

- It is a Claude Design canvas file. The `{{ ... }}`, `<sc-for>` and `<sc-if>` tags are that tool's template syntax and need its runtime, so opening the file in a browser will not render it. The real UI is built in Next.js.
- Take from it: page layout (header, ask box with example chips and answer card, four stat tiles, order list), the stat labels, spacing, colours (teal accent `#0F766E`, grey surfaces, Inter font), and the wording of labels.
- Product thumbnails are out of scope. Show the merchant name and item names only.
- The prototype shows "Open original email" links. In Demo mode these open the in-app viewer of the synthetic email instead of Gmail.
