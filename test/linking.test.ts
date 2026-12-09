import { describe, expect, it } from "vitest";
import { carrierFamily, sameShop, shopKey } from "../src/core/linking";
import { project } from "../src/core/projection";
import type { Extraction, Fact, ParcelReport } from "../src/core/index";

/**
 * Ticket 22: linking Parcels whose emails do not name their Order exactly.
 * Modelled on the four Unmatched parcels of the first manual eval, with
 * invented shops and numbers.
 */

let seq = 0;
function fact(at: string, x: Partial<Extraction>): Fact {
  seq += 1;
  return {
    source: { messageId: `m${seq}` },
    receivedAt: at,
    extraction: {
      kind: "other",
      purchaseType: null,
      merchantName: null,
      merchantOrderNumber: null,
      orderedAt: null,
      items: [],
      parcels: [],
      eventAt: at,
      unsure: false,
      ...x,
    } as Extraction,
  };
}

const parcel = (carrier: string | null, trackingNumber: string | null, status: ParcelReport["status"] = null): ParcelReport =>
  ({ carrier, trackingNumber, status, estimatedDelivery: null, pickupDeadline: null }) as ParcelReport;

const confirmation = (at: string, merchantName: string, merchantOrderNumber: string) =>
  fact(at, {
    kind: "order_confirmation",
    purchaseType: "physical_goods",
    merchantName,
    merchantOrderNumber,
    orderedAt: at.slice(0, 10),
    items: [{ name: "Lampa", nameEnglish: "Lamp", quantity: 1 }],
  });

describe("comparing shops and carriers", () => {
  it("ignores case, accents, domain endings and punctuation", () => {
    expect(shopKey("Lampy Svit.cz")).toBe("lampy svit");
    expect(sameShop("LAMPY-SVIT.CZ", "Lampy Svit")).toBe(true);
    expect(sameShop("Lampy Svit Group, a.s.", "lampysvit.cz")).toBe(false);
    expect(sameShop("Lampy Svit Brno 4", "Lampy Svit")).toBe(true);
    expect(sameShop("Lampy", "Lampy Svit")).toBe(true);
    expect(sameShop("Lampárna", "Lampy Svit")).toBe(false);
  });

  // Ticket 25's baseline: a shop says "Rondo" in the subject and "Kuchyňské potřeby Rondo" in the signature.
  it("takes a shop's brand for the end of its longer name (ticket 26)", () => {
    expect(sameShop("Rondo", "Kuchyňské potřeby Rondo")).toBe(true);
    expect(sameShop("Drogerie Kapka", "KAPKA")).toBe(true);
    expect(sameShop("Kapka.cz", "Drogerie Kapka")).toBe(true);
    expect(sameShop("Potřeby Rondo", "Kuchyňské potřeby Rondo")).toBe(true);
  });

  it("does not take part of a word, a middle word, or a generic word for a shop", () => {
    expect(sameShop("Ondo", "Kuchyňské potřeby Rondo")).toBe(false);
    expect(sameShop("Potřeby", "Kuchyňské potřeby Rondo")).toBe(false);
    expect(sameShop("Kuchyňské potřeby", "Kuchyňské potřeby Rondo")).toBe(true); // a prefix, as before
    for (const generic of ["Shop", "E-shop", "Store", "Obchod", "Group", "Online", "s.r.o.", "a.s."]) {
      expect(sameShop(generic, `Lampy Svit ${generic}`), generic).toBe(false);
    }
    expect(sameShop("Svit Shop", "Lampy Svit Shop")).toBe(true);
  });

  it("groups a carrier's services", () => {
    expect(carrierFamily("DHL Freight")).toBe(carrierFamily("DHL"));
    expect(carrierFamily("Packeta")).toBe(carrierFamily("Zásilkovna"));
    expect(carrierFamily("PPL")).not.toBe(carrierFamily("DPD"));
  });
});

describe("a Handoff that writes the order number short", () => {
  it("links its Parcel to the same shop's Order whose number ends with it", () => {
    const { orders, reviewQueue } = project([
      confirmation("2026-10-13T10:00:00Z", "Lampy Svit", "2025441188"),
      fact("2026-10-14T10:00:00Z", { kind: "handoff", merchantName: "LAMPY SVIT.CZ", merchantOrderNumber: "441188", parcels: [parcel("PPL", "40011122233")] }),
      fact("2026-10-15T08:00:00Z", { kind: "carrier_update", parcels: [parcel("PPL", "40011122233", "Out for delivery")] }),
    ]);
    expect(orders[0]!.parcels.map((p) => [p.trackingNumber, p.status])).toEqual([["40011122233", "Out for delivery"]]);
    expect(reviewQueue).toEqual([]);
  });

  it("links it when the confirmation names the shop by its brand only (ticket 26)", () => {
    const { orders, reviewQueue } = project([
      confirmation("2026-10-13T10:00:00Z", "Rondo", "2026448391"),
      fact("2026-10-14T10:00:00Z", { kind: "handoff", merchantName: "Kuchyňské potřeby Rondo", merchantOrderNumber: "448391", parcels: [parcel("PPL", "40721839455")] }),
    ]);
    expect(orders[0]!.parcels.map((p) => p.trackingNumber)).toEqual(["40721839455"]);
    expect(reviewQueue).toEqual([]);
  });

  it("does not link across shops, numbers under 6 digits, or two Orders that both fit", () => {
    const handoff = (merchantName: string, merchantOrderNumber: string) =>
      fact("2026-10-14T10:00:00Z", { kind: "handoff", merchantName, merchantOrderNumber, parcels: [parcel("PPL", "40011122233")] });
    const queued = (facts: Fact[]) => project(facts).reviewQueue.map((i) => i.reason);

    expect(queued([confirmation("2026-10-13T10:00:00Z", "Lampy Svit", "2025441188"), handoff("Hračky Kulička", "441188")])).toEqual(["unmatched_parcel"]);
    expect(queued([confirmation("2026-10-13T10:00:00Z", "Lampy Svit", "2025441188"), handoff("Lampy Svit", "41188")])).toEqual(["unmatched_parcel"]);
    expect(
      queued([
        confirmation("2026-10-13T10:00:00Z", "Lampy Svit", "2025441188"),
        confirmation("2026-10-13T11:00:00Z", "Lampy Svit", "2026441188"),
        handoff("Lampy Svit", "441188"),
      ]),
    ).toEqual(["unmatched_parcel"]);
  });
});

describe("suggesting an Order for an Unmatched parcel", () => {
  const suggestion = (facts: Fact[]) => project(facts).reviewQueue.find((i) => i.reason === "unmatched_parcel")?.suggestedOrder ?? null;

  it("suggests the Order from the same shop, still without a Parcel", () => {
    expect(
      suggestion([
        confirmation("2026-11-02T10:00:00Z", "Lékárna Zdraví", "5800112233"),
        fact("2026-11-03T10:00:00Z", { kind: "carrier_update", merchantName: "Lékárna Zdraví Brno 12", parcels: [parcel("Zásilkovna", "Z 111 2223 334", "Ready for pickup")] }),
      ]),
    ).toEqual({ merchantOrderNumber: "5800112233", why: ["same shop", "no parcel yet"] });
  });

  it("suggests the Order whose Handoff named the same carrier without a tracking number", () => {
    expect(
      suggestion([
        confirmation("2026-10-18T10:00:00Z", "Fotky Domů", "2020999888"),
        fact("2026-10-20T09:00:00Z", { kind: "handoff", merchantName: "Fotky Domů", merchantOrderNumber: "2020999888", parcels: [parcel("DHL", null)] }),
        fact("2026-10-20T15:00:00Z", { kind: "carrier_update", parcels: [parcel("DHL Freight", "00065600000", "In transit")] }),
      ]),
    ).toEqual({ merchantOrderNumber: "2020999888", why: ["its shipping email names the same carrier", "no parcel yet"] });
  });

  it("suggests nothing for a Parcel with no shop and no carrier lead, or one long after the order", () => {
    const order = confirmation("2026-10-01T10:00:00Z", "Lampy Svit", "2025441188");
    expect(suggestion([order, fact("2026-10-03T10:00:00Z", { kind: "carrier_update", parcels: [parcel("DPD", "13100000000000", "Ready for pickup")] })])).toBeNull();
    expect(
      suggestion([order, fact("2026-12-20T10:00:00Z", { kind: "carrier_update", merchantName: "Lampy Svit", parcels: [parcel("PPL", "40099999999", "In transit")] })]),
    ).toBeNull();
  });

  it("suggests nothing when two Orders fit equally well", () => {
    expect(
      suggestion([
        confirmation("2026-10-01T10:00:00Z", "Lampy Svit", "2025441188"),
        confirmation("2026-10-02T10:00:00Z", "Lampy Svit", "2025441199"),
        fact("2026-10-03T10:00:00Z", { kind: "carrier_update", merchantName: "Lampy Svit", parcels: [parcel("PPL", "40011122233", "In transit")] }),
      ]),
    ).toBeNull();
  });
});
