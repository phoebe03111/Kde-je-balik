"use server";

import { revalidatePath } from "next/cache";
import { demoCore } from "../lib/demo-core";

/** The Collected tick. The core refuses an Order it does not track. */
export async function setCollected(merchantOrderNumber: string, collected: boolean): Promise<void> {
  if (typeof merchantOrderNumber !== "string" || typeof collected !== "boolean") {
    throw new Error("Invalid Collected tick");
  }
  const core = await demoCore();
  await core.setCollected(merchantOrderNumber, collected);
  revalidatePath("/");
}
