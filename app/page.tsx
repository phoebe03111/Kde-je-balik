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
import { CheckMailButton } from "./check-mail-button";
import { appCore, appMode, appNow, askAvailability, mailboxCheckStatus, sourceHref as sourceLink } from "../lib/app-core";
import { formatAgo, formatDate, formatDateTime, formatDay } from "../lib/format";
import { displayStatus, statusTone } from "../lib/status-display";
import { AskBox } from "./ask-box";
import { CollectedTick } from "./collected-tick";
import { OpenOnHash } from "./open-on-hash";
import { HeaderArt } from "./header-art";
import { ItemsTitle } from "./items-title";
import { OrderDialog } from "./order-dialog";
import { ParcelArt } from "./parcel-art";
import { RouteProgress } from "./route-progress";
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
      <span className="visually-hidden"> (opens in a new tab)</span>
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
 * the detail says who said so. Cancelled by the person's own mark says so.
 */
function statusLabel(order: Order, status: Status): string {
  if (cancelledByYou(order)) return "Cancelled by you";
  return displayStatus(status);
}

/** A few words after the status, only where they add something the label does not say. */
function statusDetail({ order, summary }: Row): string | null {
  switch (summary.status) {
    case "In transit": {
      const eta = order.parcels.map((p) => p.estimatedDelivery).filter((d) => d !== null).sort()[0];
      return eta ? `due ${formatDate(eta)}` : null;
    }
    case "Out for delivery":
      return "arriving today";
    case "Exception":
      return "the carrier reported a problem";
    case "Collected":
      return "marked by you";
    case "Delivered":
      return "confirmed by the carrier";
    case "Cancelled":
      return cancelledByYou(order) ? null : "by the merchant";
    case "Refunded":
      return "by the merchant";
    default:
      return null;
  }
}

/** The newest email news about an Order: its confirmation, a merchant email, or a carrier update. */
function lastNews(order: Order): string | null {
  const times = [order.placedAt, ...order.events.map((e) => e.at), ...order.parcels.flatMap((p) => p.events.map((e) => e.at))]
    .filter((t): t is string => Boolean(t) && !Number.isNaN(Date.parse(t!)));
  return times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
}

function itemText(item: { nameEnglish: string; quantity: number }): string {
  return item.quantity > 1 ? `${item.nameEnglish} (×${item.quantity})` : item.nameEnglish;
}

export default async function Page() {
  const core = await appCore();
  const orders = await core.orders();
  const followUps = new Map((await core.followUps()).map((f) => [f.merchantOrderNumber, f.reasons]));
  const rows = orders
    .map((order) => ({ order, summary: summarise(order), followUps: followUps.get(order.merchantOrderNumber) ?? [] }))
    .sort(byPressing);
  // Cancelled and refunded Orders are closed and have nothing left to follow: folded below the others.
  const isClosedOff = (r: Row) => r.summary.status === "Cancelled" || r.summary.status === "Refunded";
  const active = rows.filter((r) => !isClosedOff(r));
  const closed = rows.filter(isClosedOff);
  const queue = await core.reviewQueue();
  const ignored = await core.ignoreList();
  const checkLine = await mailboxCheckStatus();
  const now = appNow();
  const mode = appMode();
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

  return (
    <main className="page">
      <header className="masthead">
        <div className="masthead-text">
          <h1>
            Kde je balík<span className="masthead-q">?</span>
          </h1>
          <p className="masthead-line">
            {mode === "personal"
              ? "Read-only from your Gmail"
              : "Demo"}
          </p>
          {checkLine && (
            <p className={checkLine.attention ? "check-status check-attention" : "check-status"} role={checkLine.attention ? "status" : undefined}>
              {checkLine.text}
            </p>
          )}
          {mode === "personal" && <CheckMailButton />}
        </div>
        <HeaderArt />
      </header>

      <section className="orders" aria-labelledby="orders-heading">
        <h2 id="orders-heading" className="section-title">
          Orders
        </h2>
        <OpenOnHash />
        {rows.length === 0 ? (
          <p className="empty">No orders yet. They appear here once an order email arrives.</p>
        ) : (
          <div className="order-list">
            {active.map((row) => (
              <OrderRow key={row.order.merchantOrderNumber} row={row} now={now} />
            ))}
          </div>
        )}
        {/* Cancelled and refunded Orders are closed: folded away, but still there to undo a mark or follow a Q&A card. */}
        {closed.length > 0 && (
          <details className="fold">
            <summary>
              {closed.length} cancelled or refunded {closed.length === 1 ? "order" : "orders"}
            </summary>
            <div className="order-list">
              {closed.map((row) => (
                <OrderRow key={row.order.merchantOrderNumber} row={row} now={now} />
              ))}
            </div>
          </details>
        )}
      </section>

      {(queue.length > 0 || ignored.length > 0) && (
        <section className="review-section" aria-labelledby="review-heading">
          <details className="review-fold">
            <summary>
              <h2 id="review-heading" className="section-title">
                Review queue
              </h2>
              {queue.length > 0 && <span className="badge">{queue.length} waiting for you</span>}
            </summary>
            <p className="section-note">Emails the agent would not decide on alone. Nothing here is tracked until you say so.</p>
            <div className="order-list">
              {queue.map((item) => (
                <ReviewCard key={item.id} item={item} sender={senders.get(item.id) ?? null} attachTargets={attachTargets} />
              ))}
            </div>
            {ignored.length > 0 && <IgnoreList entries={ignored} />}
          </details>
        </section>
      )}

      {/* Balík floats in the corner; the chat opens from there. */}
      <AskBox availability={await askAvailability(await headers())} mode={mode} />

      <p className="footnote">
        {mode === "personal" ? "" : "Invented emails. "}The agent only reads email; it never sends, cancels or changes anything.
      </p>
    </main>
  );
}

function OrderRow({ row, now }: { row: Row; now: Date }) {
  const { order, summary, followUps } = row;
  const deadlineSoon = followUps.find((r) => r.kind === "deadline_soon");
  const stuck = followUps.filter((r) => r.kind === "stuck");
  // Any open Order can be ticked: some carriers never email that a parcel was delivered or picked up (ticket 19).
  const canTick = order.collectedAt !== null || isOpen(order);
  // The person can cancel any open Order, and undo their own cancellation; a Collected Order is not open (ticket 20).
  const canCancel = isOpen(order) || cancelledByYou(order);
  const carriers = [...new Set(order.parcels.map((p) => p.carrier).filter((c) => c !== null))];
  const hasItems = order.items.length > 0;
  const titleId = `${orderAnchor(order.merchantOrderNumber)}-title`;
  const items = order.items.map(itemText);
  const title = hasItems ? <ItemsTitle items={items} /> : order.merchantName;
  const label = statusLabel(order, summary.status);
  const detail = statusDetail(row);
  const news = lastNews(order);

  const status = (
    <p className={`status status-${statusTone(summary.status)}`}>
      <span className="dot" aria-hidden="true" />
      <span className="status-label">{label}</span>
      {detail && <span className="status-detail">{detail}</span>}
    </p>
  );
  const deadline = summary.deadline && (
    <p className={deadlineSoon ? "deadline deadline-soon" : "deadline"}>
      Collect by {formatDate(summary.deadline)}
      {deadlineSoon && ` · ${daysLeftText(deadlineSoon.daysLeft)}`}
    </p>
  );
  const stuckLines = stuck.map((r) => (
    <p key={r.trackingNumber} className="stuck">
      {stuckText(r, order.parcels.length > 1)}
    </p>
  ));
  // The row says only what is urgent, in a few words; the modal has the full story.
  const shortDeadline = summary.deadline && (
    <p className={deadlineSoon ? "deadline deadline-soon" : "deadline"}>
      {deadlineSoon ? shortDaysLeft(deadlineSoon.daysLeft) : `Collect by ${formatDate(summary.deadline)}`}
    </p>
  );
  const quietSince = stuck
    .map((r) => r.lastEventAt)
    .filter((t): t is string => t !== null)
    .sort()[0];
  const shortStuck = stuck.length > 0 && (
    <p className="stuck">
      {order.parcels.length > 1 ? `${stuck.length} ${stuck.length === 1 ? "parcel" : "parcels"} quiet` : "Quiet"}
      {quietSince ? ` since ${formatDay(quietSince)}` : ", no carrier news yet"}
    </p>
  );

  return (
    <article
      id={orderAnchor(order.merchantOrderNumber)}
      aria-labelledby={titleId}
      className={followUps.length > 0 ? "row order attention" : "row order"}
    >
      <ParcelArt status={summary.status} />
      <div className="order-body">
        <div className="order-top">
          <div className="order-what">
            <h3 id={titleId}>{title}</h3>
            <p className="meta">{hasItems ? order.merchantName : "No order email, tracked from the carrier"}</p>
          </div>
          {news && (
            <p className="updated">
              <time dateTime={news} title={formatDateTime(news)}>
                {formatAgo(news, now)}
              </time>
            </p>
          )}
        </div>
        <div className="order-state">
          {status}
          {shortDeadline}
          {shortStuck}
        </div>
        <RouteProgress status={summary.status} label={label} />
      </div>

      <OrderDialog titleId={titleId}>
        <header className="dialog-head">
          <ParcelArt status={summary.status} size={112} />
          <div className="dialog-head-text">
            <p className="meta">{hasItems ? order.merchantName : "No order email, tracked from the carrier"}</p>
            <h2 id={`${titleId}-dialog`}>{title}</h2>
            {status}
            {deadline}
            {stuckLines}
          </div>
        </header>

        <RouteProgress status={summary.status} label={label} large />

        {order.items.length > 1 && (
          <section className="dialog-items" aria-label="Items">
            <h3>{order.items.length} items</h3>
            <ul>
              {order.items.map((item, i) => (
                <li key={i}>
                  <span>{item.nameEnglish}</span>
                  {item.quantity > 1 && <span className="item-quantity">×{item.quantity}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <dl className="dialog-facts">
          <dt>Order</dt>
          <dd>{order.merchantOrderNumber}</dd>
          <dt>Carrier</dt>
          <dd>{carriers.length > 0 ? carriers.join(", ") : "Not shipped yet"}</dd>
          {order.parcels.length > 1 && (
            <>
              <dt>Parcels</dt>
              <dd>{order.parcels.length}</dd>
            </>
          )}
          {news && (
            <>
              <dt>Last news</dt>
              <dd>{formatDateTime(news)}</dd>
            </>
          )}
        </dl>

        <div className="dialog-actions">
          {canTick && (
            <CollectedTick
              orderNumber={order.merchantOrderNumber}
              collected={order.collectedAt !== null}
              label="Mark as received"
              describedBy={`${titleId}-dialog`}
            />
          )}
          {canCancel && (
            <CollectedTick
              orderNumber={order.merchantOrderNumber}
              collected={cancelledByYou(order)}
              label="Mark as cancelled by me"
              kind="cancelled"
              describedBy={`${titleId}-dialog`}
            />
          )}
          <SourceLink source={order.source}>Open original email</SourceLink>
        </div>

        <section className="dialog-timeline" aria-label="Timeline">
          <h3>Timeline</h3>
          <Timeline order={order} />
        </section>
      </OrderDialog>
    </article>
  );
}

/** The urgent part of a pickup deadline, for the row: "2 days left to collect". */
function shortDaysLeft(daysLeft: number): string {
  if (daysLeft > 1) return `${daysLeft} days left to collect`;
  if (daysLeft === 1) return "1 day left to collect";
  if (daysLeft === 0) return "Last day to collect";
  return "Pickup deadline passed";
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
  return `${which}o carrier news ${since}; it was due ${formatDate(r.estimatedDelivery)}`;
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
      return "A carrier emailed about this parcel, but no order email matches it.";
    case "cancelled":
      return "The merchant says this order was cancelled. If only part of it was, keep tracking it.";
    case "refunded":
      return "The merchant sent a refund. One email cannot tell a full refund from a partial one; if only part was refunded, keep tracking it.";
    case "unsure":
      return item.kind === "other"
        ? "Probably not about an order, but the agent was not sure. If it belongs to one of your orders, attach it."
        : `Looks like ${KIND_TEXT[item.kind ?? "other"]}, but the agent had to guess. Track it if that is right.`;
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
  const items = item.items.map(itemText).join(", ");

  return (
    <article className="row review" aria-labelledby={`review-${item.id}-title`}>
      <div className="review-main">
        <div className="review-what">
          <h3 id={`review-${item.id}-title`}>{title}</h3>
          <p className="review-reason">{REVIEW_HEADING[item.reason]}</p>
          {items && <p className="items">{items}</p>}
          {details.length > 0 && <p className="meta">{details.join(" · ")}</p>}
          <p className="review-explain">{reviewExplanation(item)}</p>
          <p className="meta">
            {item.sources.map((s, i) => (
              <span key={s.messageId}>
                {i > 0 && ", "}
                <SourceLink source={s}>{item.sources.length === 1 ? "Open original email" : `Email ${i + 1}`}</SourceLink>
              </span>
            ))}
            {" · "}
            {formatDateTime(item.at)}
          </p>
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
    <div className="ignore-list">
      <h3>Ignore list</h3>
      <p className="meta">Email from these is not tracked or queued.</p>
      <ul>
        {entries.map((e) => (
          <li key={`${e.kind}|${e.value}`}>
            {e.kind === "sender" ? "Sender" : "Merchant"}: {e.value}
          </li>
        ))}
      </ul>
    </div>
  );
}
