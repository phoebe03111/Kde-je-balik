import { z } from "zod";

/** Physical statuses a carrier email (or the Handoff email) can report for a Parcel. */
export const PARCEL_STATUSES = [
  "Handed to carrier",
  "In transit",
  "Ready for pickup",
  "Out for delivery",
  "Delivered",
  "Exception",
] as const;

export const ParcelStatusSchema = z.enum(PARCEL_STATUSES);

/** What one email says about one Parcel. A Handoff email can name several. */
export const ParcelReportSchema = z.object({
  carrier: z.string().nullable().describe("The carrier's name, e.g. Zásilkovna or PPL."),
  trackingNumber: z
    .string()
    .nullable()
    .describe(
      "The carrier tracking number exactly as written, including any spaces or dashes. Null if the number is not written anywhere in the email.",
    ),
  status: ParcelStatusSchema.nullable().describe(
    [
      "The Parcel's physical status this email reports.",
      "Handed to carrier: the merchant gave it to the carrier.",
      "In transit: on its way.",
      "Ready for pickup: waiting at a pickup point or box.",
      "Out for delivery: a courier is delivering it today.",
      "Delivered: the carrier confirms delivery to the address.",
      "Exception: a failed delivery attempt, damage, return to sender or similar problem.",
    ].join(" "),
  ),
  estimatedDelivery: z.string().nullable().describe("Estimated delivery date as YYYY-MM-DD."),
  pickupDeadline: z.string().nullable().describe("Last day the Parcel can be collected, as YYYY-MM-DD."),
});

export type ParcelReport = z.infer<typeof ParcelReportSchema>;

/**
 * What the LLM extracts from one email. This is the contract between the core
 * and any LLM client (live or recorded). Fields the model cannot find are null.
 */
export const ExtractionSchema = z.object({
  kind: z
    .enum([
      "order_confirmation",
      "handoff",
      "carrier_update",
      "merchant_delivered",
      "order_cancelled",
      "order_refunded",
      "other",
    ])
    .describe(
      [
        "order_confirmation: a merchant confirming a purchase of physical goods.",
        "handoff: a merchant saying the order was given to a carrier; it names both the merchant order number and one or more carrier tracking numbers.",
        "carrier_update: a carrier (e.g. Zásilkovna, PPL, DPD, Česká pošta, GLS) reporting on a parcel.",
        "merchant_delivered: a merchant (not a carrier) saying the order was delivered.",
        "order_cancelled: a merchant saying the order was cancelled.",
        "order_refunded: a merchant saying the money for the order was refunded.",
        "other: anything else, including marketing, newsletters, review requests and account emails.",
      ].join(" "),
    ),
  purchaseType: z
    .enum(["physical_goods", "groceries_or_food", "services_or_digital"])
    .nullable()
    .describe(
      "For an order confirmation only: physical_goods (shipped goods), groceries_or_food (grocery or restaurant delivery), services_or_digital (tickets, subscriptions, downloads). Null for every other kind.",
    ),
  merchantName: z.string().nullable().describe("The merchant's name as the merchant writes it."),
  merchantOrderNumber: z.string().nullable().describe("The merchant's order number, exactly as written."),
  orderedAt: z.string().nullable().describe("Order date as YYYY-MM-DD."),
  items: z
    .array(
      z.object({
        name: z.string().describe("Product line name as the merchant writes it, without price."),
        nameEnglish: z
          .string()
          .describe(
            "The same product name in English: translated if written in another language, unchanged if already English. Keep brand and product-line names as written.",
          ),
        quantity: z.number().int(),
      }),
    )
    .describe("Every product line in the order. Empty unless the email is an order confirmation."),
  parcels: z
    .array(ParcelReportSchema)
    .describe(
      "Every Parcel a Handoff or carrier email reports on, one entry per Parcel, in the order the email lists them. Empty for every other kind.",
    ),
  eventAt: z
    .string()
    .nullable()
    .describe(
      "When the reported thing happened, as ISO 8601 date-time with offset (e.g. 2026-11-21T11:45:00+01:00). Null if the email does not say.",
    ),
  unsure: z
    .boolean()
    .describe(
      [
        "True when the email is about a purchase or a parcel but you had to guess its kind, or whether it is a confirmed order of physical goods for this person.",
        "Also true, with kind other, when the email is about one specific order of physical goods but no order kind fits: a return request, a withdrawal from the purchase, a complaint.",
        "False when you are confident otherwise, including for clear noise: marketing, newsletters, review requests, delivery ratings, account emails, invoices and tax documents, even when they name an order.",
      ].join(" "),
    ),
});

export type Extraction = z.infer<typeof ExtractionSchema>;
