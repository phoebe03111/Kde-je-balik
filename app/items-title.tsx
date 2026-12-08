/**
 * An Order's title: its first Item and how many more there are. A long name is
 * cut with an ellipsis where space is short; the count always shows. The
 * Order's details list every Item in full.
 */
export function ItemsTitle({ items }: { items: string[] }) {
  return (
    <span className="items-title">
      <span className="items-first">{items[0]}</span>
      {items.length > 1 && <> <span className="items-more">+{items.length - 1} more</span></>}
    </span>
  );
}
