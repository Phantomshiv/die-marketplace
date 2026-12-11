import { describe, expect, it, vi } from "vitest";
import type { Comparable } from "../src/domain.js";
import {
  computeEstimate,
  createPricingEngine,
  filterRelevant,
  NoComparablesError,
  removeOutliers,
} from "../src/pricing/engine.js";
import { SerpApiEbaySource } from "../src/pricing/sources.js";
import { FakePriceSource, sampleComparables } from "../src/testing/fakes.js";

function comparable(price: number, overrides: Partial<Comparable> = {}): Comparable {
  return {
    title: "GI Joe Snake Eyes 1985 complet",
    price,
    currency: "EUR",
    url: `https://exemple.test/${price}-${overrides.kind ?? "sold"}`,
    source: "eBay",
    kind: "sold",
    ...overrides,
  };
}

describe("removeOutliers", () => {
  it("écarte les prix aberrants", () => {
    const kept = removeOutliers([58, 62, 65, 70, 74, 79, 420, 1].map((p) => comparable(p)));
    expect(kept.map((c) => c.price)).toEqual([58, 62, 65, 70, 74, 79]);
  });

  it("ne filtre pas un échantillon de moins de 4 prix", () => {
    expect(removeOutliers([1, 50, 900].map((p) => comparable(p)))).toHaveLength(3);
  });
});

describe("filterRelevant", () => {
  it("écarte les annonces sans rapport avec la requête", () => {
    const kept = filterRelevant("GI Joe Snake Eyes 1985", [
      comparable(60),
      comparable(9, { title: "Coque iPhone Pikachu" }),
    ]);
    expect(kept.map((c) => c.price)).toEqual([60]);
  });
});

describe("computeEstimate", () => {
  const sample = [60, 70, 80].map((p) => comparable(p));

  it("calcule bas, médian, haut et applique le coefficient d'état", () => {
    expect(computeEstimate(sample, "MINT", "EUR")).toMatchObject({
      low: 60,
      median: 70,
      high: 80,
      conditionCoefficient: 1.2,
      suggestedPrice: 84,
      sampleSize: 3,
    });
    expect(computeEstimate(sample, "FAIR", "EUR").suggestedPrice).toBe(49);
    expect(computeEstimate(sample, "GOOD", "EUR").suggestedPrice).toBe(70);
  });

  it("décote de 10 % le prix suggéré quand l'échantillon contient des prix demandés", () => {
    const asked = [60, 70, 80].map((p) => comparable(p, { kind: "active" }));
    expect(computeEstimate(asked, "GOOD", "EUR")).toMatchObject({
      median: 70,
      askingPriceDiscount: 0.1,
      suggestedPrice: 63,
    });
    expect(computeEstimate(sample, "GOOD", "EUR").askingPriceDiscount).toBe(0);
  });

  it("arrondit au plus proche malgré le bruit flottant et ne descend jamais à zéro", () => {
    const asked = (price: number) =>
      [price, price, price].map((p, i) =>
        comparable(p, { kind: "active", url: `https://exemple.test/${i}` }),
      );
    expect(computeEstimate(asked(350), "FAIR", "EUR").suggestedPrice).toBe(221);
    expect(computeEstimate(asked(26.11), "GOOD", "EUR").suggestedPrice).toBe(23);
    expect(computeEstimate(asked(0.65), "POOR", "EUR").suggestedPrice).toBe(0.5);
  });

  it("retient 3 références, les plus proches de la médiane d'abord", () => {
    const estimate = computeEstimate(
      [40, 68, 70, 71, 100].map((p) => comparable(p)),
      "GOOD",
      "EUR",
    );
    expect(estimate.references.map((c) => c.price)).toEqual([70, 71, 68]);
  });
});

describe("createPricingEngine", () => {
  it("privilégie les ventes réussies quand elles sont assez nombreuses", async () => {
    const engine = createPricingEngine({ sources: [new FakePriceSource()], currency: "EUR" });
    const estimate = await engine.estimate("GI Joe Snake Eyes 1985 complet", "NEAR_MINT");
    expect(estimate).toMatchObject({ low: 58, median: 67.5, high: 79, sampleSize: 6 });
    expect(estimate.suggestedPrice).toBe(74);
    expect(estimate.references).toHaveLength(3);
    expect(estimate.references.every((c) => c.kind === "sold")).toBe(true);
  });

  it("complète avec les annonces actives quand les ventes manquent", async () => {
    const source = new FakePriceSource([
      comparable(60),
      comparable(70),
      comparable(80, { kind: "active" }),
    ]);
    const engine = createPricingEngine({ sources: [source], currency: "EUR" });
    expect((await engine.estimate("GI Joe Snake Eyes", "GOOD")).sampleSize).toBe(3);
  });

  it("échoue quand il y a moins de 3 comparables", async () => {
    const engine = createPricingEngine({
      sources: [new FakePriceSource(sampleComparables().slice(0, 2))],
      currency: "EUR",
    });
    await expect(engine.estimate("GI Joe Snake Eyes", "GOOD")).rejects.toThrow(NoComparablesError);
  });

  it("continue quand une source est en panne, échoue quand toutes le sont", async () => {
    const errors: string[] = [];
    const broken = new FakePriceSource(new Error("panne"));
    const engine = createPricingEngine({
      sources: [broken, new FakePriceSource()],
      currency: "EUR",
      onSourceError: (source) => errors.push(source),
    });
    await expect(engine.estimate("GI Joe Snake Eyes 1985 complet", "GOOD")).resolves.toBeDefined();
    expect(errors).toHaveLength(1);

    const allBroken = createPricingEngine({ sources: [broken], currency: "EUR" });
    await expect(allBroken.estimate("GI Joe Snake Eyes", "GOOD")).rejects.toThrow("panne");
  });

  it("compte une seule fois une annonce eBay vue par deux sources", async () => {
    const source = new FakePriceSource([
      comparable(60, { kind: "active", url: "https://www.ebay.fr/itm/111?_skw=pokemon" }),
      comparable(60, { kind: "active", url: "https://www.ebay.fr/itm/pokemon-rouge/111" }),
      comparable(70, { kind: "active", url: "https://www.ebay.fr/itm/222" }),
    ]);
    const engine = createPricingEngine({ sources: [source], currency: "EUR" });
    await expect(engine.estimate("GI Joe Snake Eyes 1985", "GOOD")).rejects.toBeInstanceOf(
      NoComparablesError,
    );
  });

  it("ignore les enchères en cours des annonces eBay de SerpApi", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          organic_results: [
            {
              title: "Game Boy",
              link: "https://www.ebay.fr/itm/1",
              price: { extracted: 90 },
              buying_format: "buy_it_now",
            },
            {
              title: "Game Boy",
              link: "https://www.ebay.fr/itm/2",
              price: { extracted: 3.5 },
              buying_format: "auction",
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const source = new SerpApiEbaySource({
      apiKey: "cle",
      marketplaceId: "EBAY_FR",
      currency: "EUR",
      fetchImpl,
    });

    const comparables = await source.search("game boy");
    expect(comparables.map((c) => [c.price, c.kind])).toEqual([[90, "active"]]);
    expect(String(fetchImpl.mock.calls[0]?.[0])).not.toContain("show_only");
  });
});
