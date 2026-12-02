import Link from "next/link";
import { isOpen, summarise, type FollowUpReason, type Order, type OrderSummary, type Source } from "../src/core/index";
import { orderAnchor } from "../lib/ask-result";
import { canAsk, DEMO_NOW, demoCore } from "../lib/demo-core";
import { formatDate, formatDateTime } from "../lib/format";
import { AskBox } from "./ask-box";
import { CollectedTick } from "./collected-tick";

// Collected ticks change the data, so the page is rendered per request.
export const dynamic = "force-dynamic";

type Status = OrderSummary["status"];

/** Most pressing first, so what needs action is at the top; finished Orders last. */
const RANK: Status[] = [
  "Exception",
  "Ready for pickup",
  "Out for delivery",
  "In transit",
  "Handed to carrier",
  "Placed",
  "Collected",
  "Delivered",
];

/** How far along the five-step bar an Order is: placed, handed over, moving, at the door or pickup point, done. */
const STAGE: Record<Status, number> = {
  Placed: 0,
  "Handed to carrier": 1,
  "In transit": 2,
  Exception: 2,
  "Ready for pickup": 3,
  "Out for delivery": 3,
  Collected: 4,
  Delivered: 4,
};

interface Row {
  order: Order;
  summary: OrderSummary;
  /** Why the Order needs attention; empty when it does not. */
  followUps: FollowUpReason[];
}

/** Orders that need attention first, then by status. */
function byPressing(a: Row, b: Row): number {
  return (
    Number(b.followUps.length > 0) - Number(a.followUps.length > 0) ||
    RANK.indexOf(a.summary.status) - RANK.indexOf(b.summary.status) ||
    (a.summary.deadline ?? "9999").localeCompare(b.summary.deadline ?? "9999") ||
    a.order.merchantName.localeCompare(b.order.merchantName)
  );
}

function sourceHref(source: Source): string {
  return `/source/${encodeURIComponent(source.messageId)}`;
}

function statusNote({ order, summary }: Row): string {
  switch (summary.status) {
    case "Placed":
      return "Not shipped yet";
    case "Handed to carrier":
      return "No carrier scan yet";
    case "In transit": {
      const eta = order.parcels.map((p) => p.estimatedDelivery).filter((d) => d !== null).sort()[0];
      return eta ? `Estimated ${formatDate(eta)}` : "On its way";
    }
    case "Out for delivery":
      return "Expected today";
    case "Ready for pickup":
      return "Waiting at the pickup point";
    case "Exception":
      return "The carrier reported a problem";
    case "Collected":
      return "Marked collected by you";
    case "Delivered":
      return "Delivered by the carrier";
  }
}

export default async function Page() {
  const core = await demoCore();
  const orders = await core.orders();
  const followUps = new Map((await core.followUps()).map((f) => [f.merchantOrderNumber, f.reasons]));
  const rows = orders
    .map((order) => ({ order, summary: summarise(order), followUps: followUps.get(order.merchantOrderNumber) ?? [] }))
    .sort(byPressing);
  const count = (...statuses: Status[]) => rows.filter((r) => statuses.includes(r.summary.status)).length;

  const stats = [
    { label: "Ready for pickup", value: count("Ready for pickup") },
    { label: "Out for delivery", value: count("Out for delivery") },
    { label: "On the way or waiting", value: count("Placed", "Handed to carrier", "In transit", "Exception") },
    { label: "Finished (collected or delivered)", value: rows.filter((r) => !isOpen(r.order)).length },
  ];

  return (
    <main className="page">
      <header className="masthead">
        <h1>Parcels</h1>
        <p className="muted">Tracking {rows.length} orders. Demo mode with invented emails, as of {formatDateTime(DEMO_NOW.toISOString())}.</p>
      </header>

      <AskBox enabled={canAsk()} />

      <section aria-label="Summary" className="stats">
        {stats.map((s) => (
          <div key={s.label} className="card stat">
            <div className="stat-label">{s.label}</div>
            <div className="stat-value">{s.value}</div>
          </div>
        ))}
      </section>

      <section className="stack">
        <h2>Orders</h2>
        {rows.length === 0 ? (
          <p className="card empty">No orders tracked yet.</p>
        ) : (
          rows.map((row) => <OrderCard key={row.order.merchantOrderNumber} row={row} />)
        )}
      </section>

      <p className="footnote muted">
        Sample data. The agent only reads email and never sends, cancels or changes anything.
      </p>
    </main>
  );
}

function OrderCard({ row }: { row: Row }) {
  const { order, summary, followUps } = row;
  const deadlineSoon = followUps.find((r) => r.kind === "deadline_soon");
  const stuck = followUps.filter((r) => r.kind === "stuck");
  const stage = STAGE[summary.status];
  const canTick = order.collectedAt !== null || order.parcels.some((p) => p.status === "Ready for pickup");
  const carriers = [...new Set(order.parcels.map((p) => p.carrier).filter((c) => c !== null))];
  const shipping =
    carriers.length > 0
      ? `${carriers.join(", ")}${order.parcels.length > 1 ? ` · ${order.parcels.length} parcels` : ""}`
      : "No carrier yet";
  const items = order.items
    .map((i) => (i.quantity > 1 ? `${i.nameEnglish} (×${i.quantity})` : i.nameEnglish))
    .join(", ");

  return (
    <article
      id={orderAnchor(order.merchantOrderNumber)}
      className={followUps.length > 0 ? "card order flagged" : "card order"}
    >
      {followUps.length > 0 && <div className="flag-label">Needs attention</div>}
      <div className="order-main">
        <div className="order-what">
          <h3>{order.merchantName}</h3>
          <div className="items">{items}</div>
          <div className="small muted">
            {shipping} · Order {order.merchantOrderNumber}
          </div>
        </div>

        <div className="order-status">
          <div className="status-line">
            <span className={`pill pill-${summary.status.toLowerCase().replaceAll(" ", "-")}`}>{summary.status}</span>
            <span className="note">{statusNote(row)}</span>
          </div>
          <div className="steps" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className={i <= stage ? "step on" : "step"} />
            ))}
          </div>
          {summary.deadline && (
            <div className={deadlineSoon ? "deadline deadline-soon" : "deadline"}>
              Collect by {formatDate(summary.deadline)}
              {deadlineSoon && ` · ${daysLeftText(deadlineSoon.daysLeft)}`}
            </div>
          )}
          {stuck.map((r) => (
            <div key={r.trackingNumber} className="stuck">
              {stuckText(r, order.parcels.length > 1)}
            </div>
          ))}
        </div>

        <div className="order-actions">
          {canTick && <CollectedTick orderNumber={order.merchantOrderNumber} collected={order.collectedAt !== null} />}
          <Link href={sourceHref(order.source)} className="small">
            Open original email
          </Link>
        </div>
      </div>

      <details className="timeline">
        <summary>Timeline</summary>
        <Timeline order={order} />
      </details>
    </article>
  );
}

function daysLeftText(daysLeft: number): string {
  if (daysLeft > 1) return `${daysLeft} days left`;
  if (daysLeft === 1) return "1 day left";
  if (daysLeft === 0) return "last day today";
  return daysLeft === -1 ? "deadline passed yesterday" : `deadline passed ${-daysLeft} days ago`;
}

function stuckText(r: Extract<FollowUpReason, { kind: "stuck" }>, nameParcel: boolean): string {
  const which = nameParcel ? `Parcel ${r.trackingNumber}: n` : "N";
  const since = r.lastEventAt ? `since ${formatDateTime(r.lastEventAt)}` : "yet";
  return `${which}o carrier update ${since}. It was due ${formatDate(r.estimatedDelivery)}.`;
}

function Timeline({ order }: { order: Order }) {
  const orderRows = [
    {
      key: "confirmed",
      when: order.placedAt ? formatDate(order.placedAt) : "—",
      what: "Order confirmed by the merchant",
      source: order.source,
    },
    ...order.events.map((e, i) => ({
      key: `merchant-${i}`,
      when: formatDateTime(e.at),
      what: "Merchant says delivered (not a carrier status)",
      source: e.source,
    })),
  ];

  return (
    <div className="timeline-body">
      <TimelineGroup title="Order" rows={orderRows} />
      {order.parcels.map((p) => (
        <TimelineGroup
          key={p.trackingNumber}
          title={`Parcel ${p.trackingNumber}${p.carrier ? ` · ${p.carrier}` : ""}`}
          rows={p.events.map((e, i) => ({
            key: `${i}`,
            when: formatDateTime(e.at),
            what: e.status,
            source: e.source,
          }))}
        />
      ))}
    </div>
  );
}

function TimelineGroup({
  title,
  rows,
}: {
  title: string;
  rows: { key: string; when: string; what: string; source: Source }[];
}) {
  return (
    <div>
      <h4>{title}</h4>
      <ol className="events">
        {rows.map((r) => (
          <li key={r.key}>
            <span className="when">{r.when}</span>
            <span className="what">{r.what}</span>
            <Link href={sourceHref(r.source)} className="small">
              Source
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
