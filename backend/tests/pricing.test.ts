import { describe, expect, it, vi } from "vitest";
import type { Comparable, PricingTarget } from "../src/domain.js";
import { computeEstimate, createPricingEngine, removeOutliers } from "../src/pricing/engine.js";
import {
  isValidComparable,
  judgeUserPrompt,
  LlmComparableJudge,
  namesCharacter,
  parseJudgeResponse,
  type Judgement,
} from "../src/pricing/judge.js";
import { SerpApiEbaySource } from "../src/pricing/sources.js";
import { FakeJudge, FakePriceSource, sampleComparables } from "../src/testing/fakes.js";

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

const SNAKE_EYES: PricingTarget = {
  query: "GI Joe Snake Eyes v2 1985 complet",
  character: "Snake Eyes",
  version: 2,
  year: 1985,
  faction: "G.I. Joe",
  packaging: "LOOSE",
  complete: true,
  condition: "GOOD",
};
/** Le cas signalé : une Dusty v2 Tiger Force sous blister, chiffrée 14 € sur des pièces détachées. */
const DUSTY_MOC: PricingTarget = {
  query: "GI Joe Dusty v2 Tiger Force 1988 MOC",
  character: "Dusty",
  version: 2,
  year: 1988,
  faction: "Tiger Force",
  packaging: "SCELLE",
  complete: true,
  condition: "NEAR_MINT",
};
const SAME_FIGURE: Judgement = {
  type: "FIGURINE",
  samePersonnage: true,
  sameVersion: true,
  packaging: "LOOSE",
  damaged: false,
};

function engineFor(comparables: Comparable[] | Error, judge = new FakeJudge()) {
  return createPricingEngine({
    sources: [new FakePriceSource(comparables)],
    judge,
    currency: "EUR",
  });
}

describe("isValidComparable", () => {
  const listing = comparable(60, { title: "GI Joe Snake Eyes v2 1985" });
  const valid = (target: PricingTarget, judgement: Partial<Judgement>, title = listing.title) =>
    isValidComparable(target, { ...listing, title }, { ...SAME_FIGURE, ...judgement });

  it("retient la même figurine, dans la même version et le même conditionnement", () => {
    expect(valid(SNAKE_EYES, {})).toBe(true);
  });

  it("écarte un autre personnage, même si le tri le laisse passer", () => {
    expect(valid(SNAKE_EYES, { samePersonnage: false })).toBe(false);
    expect(valid(SNAKE_EYES, {}, "GI Joe Lifeline v2 Tiger Force 1988")).toBe(false);
    expect(namesCharacter("Storm Shadow", "GI JOE STORMSHADOW 1984")).toBe(true);
  });

  it("écarte une autre version du même personnage", () => {
    expect(valid(SNAKE_EYES, { sameVersion: false })).toBe(false);
  });

  it("écarte pièces détachées, accessoires, véhicules, lots et autres objets", () => {
    for (const type of ["PIECE_OU_ACCESSOIRE", "VEHICULE", "LOT", "AUTRE"] as const) {
      expect(valid(SNAKE_EYES, { type })).toBe(false);
    }
  });

  it("ne mélange pas scellé (MOC), en boîte (CIB) et loose", () => {
    expect(valid(SNAKE_EYES, { packaging: "SCELLE" })).toBe(false);
    expect(valid(SNAKE_EYES, { packaging: "BOITE" })).toBe(false);
    expect(valid({ ...SNAKE_EYES, packaging: "SCELLE" }, { packaging: "LOOSE" })).toBe(false);
    expect(valid({ ...SNAKE_EYES, packaging: "SCELLE" }, { packaging: "BOITE" })).toBe(false);
    expect(valid({ ...SNAKE_EYES, packaging: "BOITE" }, { packaging: "BOITE" })).toBe(true);
    const sealed = { ...SNAKE_EYES, packaging: "SCELLE" } as const;
    expect(valid(sealed, { packaging: "SCELLE" }, "GI Joe Snake Eyes v2 1985 MOC")).toBe(true);
  });

  it("exige que le titre affirme le scellage et ne dise pas l'emballage ouvert", () => {
    const sealed = (title: string) =>
      valid({ ...SNAKE_EYES, packaging: "SCELLE" }, { packaging: "SCELLE" }, title);
    expect(sealed("GI Joe Snake Eyes 1985 sous blister")).toBe(true);
    expect(sealed("GI Joe Snake Eyes 1985 factory sealed")).toBe(true);
    expect(sealed("GI Joe Snake Eyes 1985 figure sealed")).toBe(true);
    expect(sealed("GI Joe Snake Eyes 1985 carded")).toBe(false);
    expect(sealed("GI Joe Snake Eyes 1985 unpunched card AFA graded")).toBe(false);
    expect(sealed("GI Joe Snake Eyes 1985 MOC opened blister")).toBe(false);
    expect(sealed("GI Joe Snake Eyes 1985 MOC unopened")).toBe(true);
    expect(sealed("GI Joe Snake Eyes 1985 MOC never opened")).toBe(true);
    expect(sealed("GI Joe Snake Eyes 1985 carte jamais ouverte")).toBe(true);
  });

  it("écarte copies, customs, emballages refaits, rééditions et fabricants sous licence", () => {
    for (const word of ["repro", "reproduction", "custom", "resealed", "re-sealed", "recard", "25th Anniversary", "Classified", "Funskool", "Retro Collection"]) {
      expect(valid(SNAKE_EYES, {}, `GI Joe Snake Eyes v2 1985 ${word}`)).toBe(false);
    }
  });

  it("garde les annonces de la gamme moderne pour une figurine moderne", () => {
    const modern = { ...SNAKE_EYES, year: 2023, version: null };
    expect(valid(modern, {}, "GI Joe Classified Snake Eyes 2023")).toBe(true);
    expect(valid(modern, {}, "GI Joe Classified Snake Eyes 2023 custom")).toBe(false);
  });

  it("exige l'année ou le numéro de version dans le titre, sans autre année", () => {
    const dusty = (title: string) =>
      isValidComparable(DUSTY_MOC, { ...listing, title }, { ...SAME_FIGURE, packaging: "SCELLE" });
    expect(dusty("GI Joe Dusty Tiger Force 1988 MOC")).toBe(true);
    expect(dusty("GI Joe Dusty v2 Tiger Force MOC")).toBe(true);
    expect(dusty("GI Joe Dusty Tiger Force MOC")).toBe(false);
    expect(dusty("GI Joe Dusty v2 1991 MOC")).toBe(false);
    expect(dusty("GI Joe Dusty v3 MOC")).toBe(false);
    expect(
      isValidComparable(
        { ...DUSTY_MOC, year: null, version: null },
        { ...listing, title: "GI Joe Dusty Tiger Force 1988 MOC" },
        { ...SAME_FIGURE, packaging: "SCELLE" },
      ),
    ).toBe(false);
  });

  it("n'accepte un exemplaire cassé ou incomplet que pour une figurine elle-même abîmée ou incomplète", () => {
    expect(valid(SNAKE_EYES, { damaged: true })).toBe(false);
    expect(valid({ ...SNAKE_EYES, condition: "POOR" }, { damaged: true })).toBe(true);
    expect(valid({ ...SNAKE_EYES, complete: false }, { damaged: true })).toBe(true);
  });
});

describe("LlmComparableJudge", () => {
  it("décrit la cible et numérote les annonces, puis relit la réponse dans l'ordre", async () => {
    const completeText = vi.fn().mockResolvedValue(
      'Voici : {"annonces":[{"i":1,"type":"PIECE_OU_ACCESSOIRE","meme_personnage":false,"meme_version":false,"conditionnement":"LOOSE","abime":false},{"i":0,"type":"FIGURINE","meme_personnage":true,"meme_version":true,"conditionnement":"SCELLE","abime":false}]}',
    );
    const judgements = await new LlmComparableJudge({ completeText }).judge(DUSTY_MOC, [
      "GI Joe Dusty v2 Tiger Force 1988 MOC",
      "GI JOE - TIGER FLY - GUN CANNON",
    ]);
    expect(completeText.mock.calls[0]?.[1]).toBe(
      judgeUserPrompt(DUSTY_MOC, ["GI Joe Dusty v2 Tiger Force 1988 MOC", "GI JOE - TIGER FLY - GUN CANNON"]),
    );
    expect(completeText.mock.calls[0]?.[1]).toContain("personnage : Dusty, version : v2, année : 1988");
    expect(judgements.map((j) => j.type)).toEqual(["FIGURINE", "PIECE_OU_ACCESSOIRE"]);
    expect(judgements[0]?.packaging).toBe("SCELLE");
  });

  it("juge les titres par lots et garde l'ordre", async () => {
    const row = (i: number, type: string) =>
      `{"i":${i},"type":"${type}","meme_personnage":true,"meme_version":true,"conditionnement":"SCELLE","abime":false}`;
    const completeText = vi
      .fn()
      .mockResolvedValueOnce(`{"annonces":[${row(0, "FIGURINE")}]}`)
      .mockResolvedValueOnce(`{"annonces":[${row(0, "LOT")}]}`);
    const titles = Array.from({ length: 21 }, (_, i) => `Dusty ${i}`);
    const judgements = await new LlmComparableJudge({ completeText }).judge(DUSTY_MOC, titles);
    expect(completeText).toHaveBeenCalledTimes(2);
    expect(judgements).toHaveLength(21);
    expect(judgements[0]?.type).toBe("FIGURINE");
    expect(judgements[20]?.type).toBe("LOT");
  });

  it("écarte une annonce que le LLM n'a pas jugée ou a mal décrite", () => {
    const judgements = parseJudgeResponse(
      '{"annonces":[{"i":0,"type":"???","meme_personnage":"oui"},{"i":7,"type":"FIGURINE"},{"i":1,"type":"FIGURINE","meme_personnage":true,"meme_version":true}]}',
      2,
    );
    expect(judgements).toEqual([
      { type: "AUTRE", samePersonnage: false, sameVersion: false, packaging: "LOOSE", damaged: false },
      { type: "AUTRE", samePersonnage: false, sameVersion: false, packaging: "LOOSE", damaged: false },
    ]);
    expect(() => parseJudgeResponse("désolé", 1)).toThrow("sans JSON");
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

describe("contrôle de plausibilité", () => {
  const moc = (price: number) =>
    comparable(price, { title: "GI Joe Dusty v2 Tiger Force 1988 MOC", url: `https://exemple.test/moc-${price}` });
  const loose = (price: number) =>
    comparable(price, { title: "GI Joe Dusty v2 Tiger Force 1988 loose", url: `https://exemple.test/loose-${price}` });

  it("retire le prix d'une figurine scellée chiffrée sous la même figurine loose", async () => {
    const estimate = await engineFor([
      ...[12.9, 13.95, 14.95].map(moc),
      ...[35, 40, 45].map(loose),
    ]).estimate(DUSTY_MOC);
    expect(estimate).toMatchObject({ confidence: "low", suggestedPrice: null, median: 13.95 });
    expect(estimate.implausible).toContain("inférieure à celle de la même figurine loose (40 EUR, 3 annonces)");
  });

  it("élargit la recherche d'une figurine scellée tant que le contrôle manque d'annonces loose", async () => {
    const source = new FakePriceSource([12.9, 13.95, 14.95].map(moc));
    await createPricingEngine({ sources: [source], judge: new FakeJudge(), currency: "EUR" }).estimate(DUSTY_MOC);
    expect(source.queries).toEqual(["GI Joe Dusty v2 Tiger Force 1988 MOC", "GI Joe Dusty 1988"]);
  });

  it("garde le prix quand la figurine scellée vaut plus que la loose", async () => {
    const estimate = await engineFor([
      ...[600, 650, 700].map(moc),
      ...[35, 40, 45].map(loose),
    ]).estimate(DUSTY_MOC);
    expect(estimate.confidence).toBe("ok");
    expect(estimate.implausible).toBeUndefined();
  });
});

describe("createPricingEngine", () => {
  it("privilégie les ventes réussies quand elles sont assez nombreuses", async () => {
    const estimate = await engineFor(sampleComparables()).estimate({
      ...SNAKE_EYES,
      condition: "NEAR_MINT",
    });
    expect(estimate).toMatchObject({
      confidence: "ok",
      low: 58,
      median: 67.5,
      high: 79,
      sampleSize: 6,
    });
    expect(estimate.suggestedPrice).toBe(74);
    expect(estimate.references).toHaveLength(3);
    expect(estimate.references.every((c) => c.kind === "sold")).toBe(true);
  });

  it("complète avec les annonces actives quand les ventes manquent", async () => {
    const engine = engineFor([comparable(60), comparable(70), comparable(80, { kind: "active" })]);
    expect((await engine.estimate(SNAKE_EYES)).sampleSize).toBe(3);
  });

  it("ne chiffre pas une Dusty MOC sur des pièces, un véhicule ou un autre personnage", async () => {
    const listing = (title: string, price: number) =>
      comparable(price, { title, kind: "active", url: `https://www.ebay.fr/itm/${price * 100}` });
    const source = new FakePriceSource([
      listing("GI JOE - TIGER FLY - TIGER FORCE - GUN CANNON - HASBRO - 1988", 12.9),
      listing("HASBRO GI JOE Armes et pièces - 1988 Tiger Force Tiger Cat - Haut du", 14.95),
      listing("HASBRO GI JOE - 1988 Tiger Force Lifeline v2 - Entrejambe cassé vintage", 13.95),
      listing("GI Joe Dusty v2 Tiger Force 1988 loose complet", 35),
      listing("GI Joe Dusty v1 1985 MOC", 300),
      listing("GI Joe Dusty Tiger Force 1988 sac à dos", 8),
      listing("GI Joe Dusty v2 Tiger Force 1988 MOC sous blister", 620),
    ]);
    const judge = new FakeJudge();
    const estimate = await createPricingEngine({ sources: [source], judge, currency: "EUR" }).estimate(
      DUSTY_MOC,
    );

    expect(estimate).toMatchObject({ confidence: "low", suggestedPrice: null, sampleSize: 1 });
    expect(estimate.references.map((c) => c.price)).toEqual([620]);
    expect(estimate.rejectedCount).toBe(6);
    // Les annonces qui ne nomment pas Dusty ne sont même pas soumises au tri.
    expect(judge.calls[0]).toHaveLength(3);
    // Faute de comparables, une requête plus large est tentée avant de renoncer.
    expect(source.queries).toEqual(["GI Joe Dusty v2 Tiger Force 1988 MOC", "GI Joe Dusty 1988"]);
  });

  it("chiffre une figurine scellée sur ses seuls comparables scellés", async () => {
    const listing = (title: string, price: number) =>
      comparable(price, { title, kind: "active", url: `https://www.ebay.fr/itm/${price}` });
    const estimate = await engineFor([
      listing("GI Joe Dusty v2 Tiger Force 1988 MOC", 560),
      listing("GI Joe Dusty Tiger Force 1988 sous blister", 600),
      listing("GI Joe Dusty v2 1988 MOSC", 640),
      listing("GI Joe Dusty v2 Tiger Force 1988 loose", 30),
      listing("GI Joe Dusty v2 Tiger Force CIB", 90),
    ]).estimate({ ...DUSTY_MOC, condition: "GOOD" });
    expect(estimate).toMatchObject({ confidence: "ok", low: 560, median: 600, high: 640, sampleSize: 3 });
    expect(estimate.suggestedPrice).toBe(540);
  });

  it("ne propose aucun prix avec moins de 3 comparables valides", async () => {
    const estimate = await engineFor(sampleComparables().slice(0, 2)).estimate(SNAKE_EYES);
    expect(estimate).toMatchObject({ confidence: "low", suggestedPrice: null, sampleSize: 2 });
  });

  it("échoue quand le tri des comparables est indisponible, plutôt que de chiffrer sans tri", async () => {
    const engine = engineFor(sampleComparables(), new FakeJudge(new Error("LLM indisponible")));
    await expect(engine.estimate(SNAKE_EYES)).rejects.toThrow("LLM indisponible");
  });

  it("continue quand une source est en panne, échoue quand toutes le sont", async () => {
    const errors: string[] = [];
    const broken = new FakePriceSource(new Error("panne"));
    const engine = createPricingEngine({
      sources: [broken, new FakePriceSource()],
      judge: new FakeJudge(),
      currency: "EUR",
      onSourceError: (source) => errors.push(source),
    });
    await expect(engine.estimate(SNAKE_EYES)).resolves.toMatchObject({ confidence: "ok" });
    expect(errors).toHaveLength(1);

    await expect(engineFor(new Error("panne")).estimate(SNAKE_EYES)).rejects.toThrow("panne");
  });

  it("compte une seule fois une annonce eBay vue par deux sources", async () => {
    const engine = engineFor([
      comparable(60, { kind: "active", url: "https://www.ebay.fr/itm/111?_skw=snake" }),
      comparable(60, { kind: "active", url: "https://www.ebay.fr/itm/snake-eyes/111" }),
      comparable(70, { kind: "active", url: "https://www.ebay.fr/itm/222" }),
    ]);
    expect(await engine.estimate(SNAKE_EYES)).toMatchObject({ confidence: "low", sampleSize: 2 });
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
