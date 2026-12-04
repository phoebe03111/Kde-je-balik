import type { ReactNode } from "react";
import {
  isOpen,
  summarise,
  UNKNOWN_MERCHANT,
  type FollowUpReason,
  type IgnoreEntry,
  type Order,
  type OrderEvent,
  type OrderSummary,
  type ReviewItem,
  type Source,
} from "../src/core/index";
import { orderAnchor } from "../lib/ask-result";
import { headers } from "next/headers";
import { appCore, appMode, appNow, askAvailability, mailboxCheckStatus, sourceHref as sourceLink } from "../lib/app-core";
import { formatDate, formatDateTime } from "../lib/format";
import { AskBox } from "./ask-box";
import { CollectedTick } from "./collected-tick";
import { OpenOnHash } from "./open-on-hash";
import { ReviewActions, type AttachTarget } from "./review-actions";

// Collected ticks and Review queue decisions change the data, so the page is rendered per request.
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
  "Cancelled",
  "Refunded",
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
  Cancelled: -1,
  Refunded: -1,
};

interface Row {
  order: Order;
  summary: OrderSummary;
  /** Why the Order needs attention; empty when it does not. */
  followUps: FollowUpReason[];
}

/**
 * Open Orders first, most pressing at the top: those that need attention, then
 * by status, then the nearest pickup deadline. Finished Orders (Collected,
 * Received, Delivered) are one group below. Within each, the newest order first.
 */
function byPressing(a: Row, b: Row): number {
  const openA = isOpen(a.order);
  const openB = isOpen(b.order);
  if (openA !== openB) return openA ? -1 : 1;
  if (openA) {
    const pressing =
      Number(b.followUps.length > 0) - Number(a.followUps.length > 0) ||
      RANK.indexOf(a.summary.status) - RANK.indexOf(b.summary.status) ||
      (a.summary.deadline ?? "9999").localeCompare(b.summary.deadline ?? "9999");
    if (pressing) return pressing;
  }
  return orderDate(b.order) - orderDate(a.order) || a.order.merchantName.localeCompare(b.order.merchantName);
}

/** When the Order was placed: its confirmation's date, else its earliest email news (an Order found only through its Parcel). */
function orderDate(order: Order): number {
  if (order.placedAt) return Date.parse(order.placedAt);
  const times = [...order.parcels.flatMap((p) => p.events.map((e) => e.at)), ...order.events.map((e) => e.at)]
    .map((t) => Date.parse(t))
    .filter((t) => !Number.isNaN(t));
  return times.length > 0 ? Math.min(...times) : 0;
}

function sourceHref(source: Source): string {
  return sourceLink(source.messageId);
}

/** A Source opens in a new tab (the in-app viewer, or Gmail in Personal mode), so the order list stays put. */
function SourceLink({ source, className, children }: { source: Source; className?: string; children: ReactNode }) {
  return (
    <a href={sourceHref(source)} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

/** Cancelled by the person's own mark, not by a merchant's email (ticket 20). */
function cancelledByYou(order: Order): boolean {
  return order.status === "Cancelled" && order.cancelledByPersonAt !== null && !order.events.some((e) => e.kind === "cancelled");
}

/**
 * The status as the page shows it. Collected (the person's tick) and Delivered
 * (the carrier's report) both mean the person has it: one label, "Received";
 * the note says who said so. Cancelled by the person's own mark says so.
 */
function statusLabel(order: Order, status: Status): string {
  if (status === "Collected" || status === "Delivered") return "Received";
  if (cancelledByYou(order)) return "Cancelled by you";
  return status;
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
      return order.collectedAt ? `You marked it received on ${formatDate(order.collectedAt.slice(0, 10))}` : "You marked it received";
    case "Delivered":
      return "Delivered by the carrier";
    case "Cancelled":
      return cancelledByYou(order) ? `You marked it cancelled on ${formatDate(order.cancelledByPersonAt!.slice(0, 10))}` : "Cancelled by the merchant";
    case "Refunded":
      return "Refunded by the merchant";
  }
}

export default async function Page() {
  const core = await appCore();
  const orders = await core.orders();
  const followUps = new Map((await core.followUps()).map((f) => [f.merchantOrderNumber, f.reasons]));
  const rows = orders
    .map((order) => ({ order, summary: summarise(order), followUps: followUps.get(order.merchantOrderNumber) ?? [] }))
    .sort(byPressing);
  const count = (...statuses: Status[]) => rows.filter((r) => statuses.includes(r.summary.status)).length;
  // Cancelled and refunded Orders are closed and have nothing left to follow: folded below the others.
  const isClosedOff = (r: Row) => r.summary.status === "Cancelled" || r.summary.status === "Refunded";
  const active = rows.filter((r) => !isClosedOff(r));
  const closed = rows.filter(isClosedOff);
  const queue = await core.reviewQueue();
  const ignored = await core.ignoreList();
  const checkLine = await mailboxCheckStatus();
  const senders = new Map(
    await Promise.all(
      queue.map(async (item) => [item.id, (await core.source(item.sources[0]!.messageId))?.from ?? null] as const),
    ),
  );
  const attachTargets: AttachTarget[] = rows
    .filter((r) => r.order.status === "Placed")
    .map((r) => ({
      merchantOrderNumber: r.order.merchantOrderNumber,
      label: `${r.order.merchantName} · ${r.order.merchantOrderNumber}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const stats = [
    { label: "Ready for pickup", value: count("Ready for pickup") },
    { label: "Out for delivery", value: count("Out for delivery") },
    { label: "On the way or waiting", value: count("Placed", "Handed to carrier", "In transit", "Exception") },
    { label: "Finished or closed", value: rows.filter((r) => !isOpen(r.order)).length },
  ];

  return (
    <main className="page">
      <header className="masthead">
        <h1>Kde je balík?</h1>
        <p className="muted">
          Tracking {rows.length} orders.{" "}
          {appMode() === "personal"
            ? "Personal mode, read-only from your Gmail."
            : `Demo mode with invented emails, as of ${formatDateTime(appNow().toISOString())}.`}
        </p>
        {checkLine && (
          <p className={checkLine.attention ? "small check-status check-attention" : "small muted check-status"} role={checkLine.attention ? "status" : undefined}>
            {checkLine.text}
          </p>
        )}
      </header>

      <AskBox availability={await askAvailability(await headers())} mode={appMode()} />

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
        <OpenOnHash />
        {rows.length === 0 ? (
          <p className="card empty">No orders tracked yet.</p>
        ) : (
          active.map((row) => <OrderCard key={row.order.merchantOrderNumber} row={row} />)
        )}
        {/* Cancelled and refunded Orders are closed: folded away, but still there to undo a mark or follow a Q&A card. */}
        {closed.length > 0 && (
          <details className="closed-orders">
            <summary>
              Show {closed.length} cancelled or refunded order{closed.length === 1 ? "" : "s"}
            </summary>
            <div className="stack">
              {closed.map((row) => (
                <OrderCard key={row.order.merchantOrderNumber} row={row} />
              ))}
            </div>
          </details>
        )}
      </section>

      {(queue.length > 0 || ignored.length > 0) && (
        <section className="stack" aria-labelledby="review-heading">
          <h2 id="review-heading">
            Review queue{queue.length > 0 && <span className="count"> · {queue.length} waiting for you</span>}
          </h2>
          <p className="small muted section-note">
            Emails the agent will not decide on alone. Nothing here is tracked until you say so.
          </p>
          {queue.map((item) => (
            <ReviewCard key={item.id} item={item} sender={senders.get(item.id) ?? null} attachTargets={attachTargets} />
          ))}
          {ignored.length > 0 && <IgnoreList entries={ignored} />}
        </section>
      )}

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
  // Any open Order can be ticked: some carriers never email that a parcel was delivered or picked up (ticket 19).
  const canTick = order.collectedAt !== null || isOpen(order);
  // The person can cancel any open Order, and undo their own cancellation; a Collected Order is not open (ticket 20).
  const canCancel = isOpen(order) || cancelledByYou(order);
  const carriers = [...new Set(order.parcels.map((p) => p.carrier).filter((c) => c !== null))];
  const shipping =
    carriers.length > 0
      ? `${carriers.join(", ")}${order.parcels.length > 1 ? ` · ${order.parcels.length} parcels` : ""}`
      : "No carrier yet";
  const items =
    order.items.length > 0
      ? order.items.map((i) => (i.quantity > 1 ? `${i.nameEnglish} (×${i.quantity})` : i.nameEnglish)).join(", ")
      : "No order email: tracked from the carrier's emails";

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
            <span className={`pill pill-${summary.status.toLowerCase().replaceAll(" ", "-")}`}>
              {statusLabel(order, summary.status)}
            </span>
            <span className="note">{statusNote(row)}</span>
          </div>
          {stage >= 0 && (
            <div className="steps" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className={i <= stage ? "step on" : "step"} />
              ))}
            </div>
          )}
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
          {canTick && (
            <CollectedTick orderNumber={order.merchantOrderNumber} collected={order.collectedAt !== null} label="Mark as received" />
          )}
          {canCancel && (
            <CollectedTick orderNumber={order.merchantOrderNumber} collected={cancelledByYou(order)} label="Mark as cancelled by me" kind="cancelled" />
          )}
          <SourceLink source={order.source} className="small">
            Open original email
          </SourceLink>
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

const ORDER_EVENT_TEXT: Record<OrderEvent["kind"], string> = {
  merchant_delivered: "Merchant says delivered (not a carrier status)",
  cancelled: "Merchant cancelled the order",
  refunded: "Merchant refunded the order",
  partly_cancelled: "Merchant cancelled part of the order (you said)",
  partly_refunded: "Merchant refunded part of the order (you said)",
  linked_email: "Email you linked to this order",
};

function Timeline({ order }: { order: Order }) {
  const orderRows = [
    {
      key: "confirmed",
      when: order.placedAt ? formatDate(order.placedAt) : "—",
      what: order.items.length > 0 ? "Order confirmed by the merchant" : "First email about this parcel",
      source: order.source,
    },
    ...order.events.map((e, i) => ({
      key: `merchant-${i}`,
      when: formatDateTime(e.at),
      what: ORDER_EVENT_TEXT[e.kind],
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
            <SourceLink source={r.source} className="small">
              Source
            </SourceLink>
          </li>
        ))}
      </ol>
    </div>
  );
}

const REVIEW_HEADING: Record<ReviewItem["reason"], string> = {
  unmatched_parcel: "Unmatched parcel",
  cancelled: "Cancelled by the merchant",
  refunded: "Refunded by the merchant",
  unsure: "The agent is not sure",
};

function reviewExplanation(item: ReviewItem): string {
  switch (item.reason) {
    case "unmatched_parcel":
      return "A carrier wrote about this parcel, but no order email explains it. Attach it to an order, track it on its own, or remove it.";
    case "cancelled":
      return "The merchant wrote that this order was cancelled. If only part of it was (say, one item), keep tracking it as usual. Removing it removes the whole order for good.";
    case "refunded":
      return "The merchant wrote about a refund for this order. One email cannot tell a full refund from a partial one. If only part was refunded, keep tracking it as usual. Removing it removes the whole order for good.";
    case "unsure":
      return item.kind === "other"
        ? "The agent thinks this email is not about an order, but was not sure. Read it. If it is about one of your orders, attach it to that order; if it is about an order not on the list, say so; otherwise remove it."
        : `This looks like ${KIND_TEXT[item.kind ?? "other"]}, but the agent had to guess. Track it if that is right.`;
  }
}

const KIND_TEXT: Record<NonNullable<ReviewItem["kind"]>, string> = {
  order_confirmation: "an order confirmation",
  handoff: "a shipping email from the merchant",
  carrier_update: "a carrier update",
  merchant_delivered: "a delivery email from the merchant",
  order_cancelled: "a cancellation",
  order_refunded: "a refund",
  other: "something else",
};

function ReviewCard({
  item,
  sender,
  attachTargets,
}: {
  item: ReviewItem;
  sender: string | null;
  attachTargets: AttachTarget[];
}) {
  const title = item.merchantName ?? item.carrier ?? sender ?? "Unknown sender";
  // An email the agent set aside: no order data to track, but the person can say where it belongs.
  const setAside = item.reason === "unsure" && item.kind === "other";
  const details = [
    item.merchantOrderNumber && `Order ${item.merchantOrderNumber}`,
    item.trackingNumber && `Parcel ${item.trackingNumber}${item.carrier ? ` · ${item.carrier}` : ""}`,
    item.status,
  ].filter(Boolean);
  const items = item.items
    .map((i) => (i.quantity > 1 ? `${i.nameEnglish} (×${i.quantity})` : i.nameEnglish))
    .join(", ");

  return (
    <article className="card review">
      <div className="review-main">
        <div className="review-what">
          <div className="review-reason">{REVIEW_HEADING[item.reason]}</div>
          <h3>{title}</h3>
          {items && <div className="items">{items}</div>}
          {details.length > 0 && <div className="small muted">{details.join(" · ")}</div>}
          <p className="small review-explain">{reviewExplanation(item)}</p>
          <div className="small review-sources">
            {item.sources.length === 1 ? "Source: " : "Sources: "}
            {item.sources.map((s, i) => (
              <span key={s.messageId}>
                {i > 0 && ", "}
                <SourceLink source={s}>{item.sources.length === 1 ? "open original email" : `email ${i + 1}`}</SourceLink>
              </span>
            ))}
            {" · "}
            {formatDateTime(item.at)}
          </div>
        </div>
        <ReviewActions
          itemId={item.id}
          canTrack={item.kind !== "other"}
          attachTargets={item.reason === "unmatched_parcel" || setAside ? attachTargets : null}
          canMarkMissed={setAside}
          orderNews={item.reason === "cancelled" || item.reason === "refunded" ? item.reason : null}
          suggested={item.suggestedOrder}
          merchantName={item.merchantName && item.merchantName !== UNKNOWN_MERCHANT ? item.merchantName : null}
          sender={sender}
        />
      </div>
    </article>
  );
}

function IgnoreList({ entries }: { entries: IgnoreEntry[] }) {
  return (
    <div className="card ignore-list">
      <h3>Ignore list</h3>
      <p className="small muted">Email from these is not tracked or queued.</p>
      <ul>
        {entries.map((e) => (
          <li key={`${e.kind}|${e.value}`} className="small">
            {e.kind === "sender" ? "Sender" : "Merchant"}: {e.value}
          </li>
        ))}
      </ul>
    </div>
  );
}
