# 24: A shorter Demo Review queue, and open space in the chat

**What to build:** The Demo's Review queue shows three items instead of five, each a different kind of decision. The chat panel opens with empty space between the greeting and the suggestions.

**Blocked by:** none

**Status:** resolved

- [x] Left out of the Demo: the Unmatched parcel with no suggested Order, and the cancelled lamp Order. The tests keep both.
- [x] The live Demo's database still holds their facts, and the nightly reset never deletes facts, so the Demo reads only facts of its current emails. Nothing is deleted.
- [x] The panel has a minimum height; the suggestions and the input stay at the bottom. It shrinks on short screens.
- [x] A click outside the chat closes it, as Escape and the close button do.
- [x] The Demo's header line says only "Demo". The footer still says the emails are invented.
- [x] An Order's title, in the list and on a chat reply's card, is its first Item and "+N more". Its details list every Item.
- [x] Personal mode's header no longer shows a failed mailbox check's error. `mailbox_checks` and the job's log still have it.
