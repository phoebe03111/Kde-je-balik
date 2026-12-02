import { z } from "zod";

/**
 * What the LLM extracts from one email. This is the contract between the core
 * and any LLM client (live or recorded). Fields the model cannot find are null.
 */
export const ExtractionSchema = z.object({
  kind: z
    .enum(["order_confirmation", "other"])
    .describe("order_confirmation: a merchant confirming a purchase of physical goods. other: anything else."),
  merchantName: z.string().nullable().describe("The merchant's name as the merchant writes it."),
  merchantOrderNumber: z.string().nullable().describe("The merchant's order number, exactly as written."),
  orderedAt: z.string().nullable().describe("Order date as YYYY-MM-DD."),
  items: z
    .array(
      z.object({
        name: z.string().describe("Product line name as the merchant writes it, without price."),
        quantity: z.number().int(),
      }),
    )
    .describe("Every product line in the order."),
});

export type Extraction = z.infer<typeof ExtractionSchema>;
