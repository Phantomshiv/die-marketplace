import type { Comparable, Condition, Packaging, PriceEstimate, PricingTarget } from "../domain.js";
import {
  confirmsEdition,
  isOriginal,
  isSameFigure,
  isValidComparable,
  namesCharacter,
  provenPackaging,
  type ComparableJudge,
} from "./judge.js";
import type { PriceSource } from "./sources.js";

/** Coefficient appliqué au prix médian selon l'état évalué par l'IA. */
export const CONDITION_COEFFICIENTS: Record<Condition, number> = {
  MINT: 1.2,
  NEAR_MINT: 1.1,
  GOOD: 1,
  FAIR: 0.7,
  POOR: 0.4,
};

/** Un prix demandé dépasse en général le prix réellement payé. */
export const ASKING_PRICE_DISCOUNT = 0.1;

/** En dessous, la fiche est signalée « faible confiance » et ne reçoit aucun prix. */
export const MIN_COMPARABLES = 3;
/** En dessous de ce nombre de ventes réussies, les annonces actives complètent l'échantillon. */
const MIN_SOLD_SAMPLE = 5;

/** Nombre maximal d'annonces soumises au tri par requête. */
const MAX_JUDGED = 60;

function quantile(sorted: number[], q: number): number {
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const a = sorted[lower] ?? 0;
  const b = sorted[upper] ?? a;
  return a + (b - a) * (position - lower);
}

/** Écarte les prix hors de [Q1 - 1,5 IQR ; Q3 + 1,5 IQR] (règle de Tukey). */
export function removeOutliers(comparables: Comparable[]): Comparable[] {
  if (comparables.length < 4) return comparables;
  const prices = comparables.map((c) => c.price).sort((a, b) => a - b);
  const q1 = quantile(prices, 0.25);
  const q3 = quantile(prices, 0.75);
  const margin = 1.5 * (q3 - q1);
  return comparables.filter((c) => c.price >= q1 - margin && c.price <= q3 + margin);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Arrondi commercial ; la marge compense le bruit des multiplications flottantes (220,4999… pour 220,5). */
function roundPrice(value: number): number {
  const exact = value + 1e-9;
  return exact >= 20 ? Math.round(exact) : Math.max(0.5, Math.round(exact * 2) / 2);
}

/** Une annonce eBay revient sous des adresses différentes selon la source : son numéro fait foi. */
function listingKey(url: string): string {
  const ebayItem = /ebay\.[a-z.]+\/itm\/(?:[^/?#]+\/)?(\d+)/i.exec(url)?.[1];
  return ebayItem ? `ebay:${ebayItem}` : url;
}

export function computeEstimate(
  comparables: Comparable[],
  condition: Condition,
  currency: string,
  rejectedCount = 0,
): PriceEstimate {
  const enough = comparables.length >= MIN_COMPARABLES;
  const kept = removeOutliers(comparables);
  const prices = kept.map((c) => c.price).sort((a, b) => a - b);
  const median = quantile(prices, 0.5);
  const coefficient = CONDITION_COEFFICIENTS[condition];
  const askingPriceDiscount = kept.every((c) => c.kind === "sold") ? 0 : ASKING_PRICE_DISCOUNT;
  const references = [...kept]
    .sort(
      (a, b) =>
        Number(b.kind === "sold") - Number(a.kind === "sold") ||
        Math.abs(a.price - median) - Math.abs(b.price - median),
    )
    .slice(0, 3);
  return {
    confidence: enough ? "ok" : "low",
    currency,
    low: round2(prices[0] ?? 0),
    median: round2(median),
    high: round2(prices.at(-1) ?? 0),
    conditionCoefficient: coefficient,
    askingPriceDiscount,
    suggestedPrice: enough ? roundPrice(median * coefficient * (1 - askingPriceDiscount)) : null,
    sampleSize: kept.length,
    rejectedCount,
    references,
  };
}

const PACKAGING_RANK: Record<Packaging, number> = { LOOSE: 0, BOITE: 1, SCELLE: 2 };
const PACKAGING_LABEL: Record<Packaging, string> = { LOOSE: "loose", BOITE: "en boîte", SCELLE: "scellée" };

/**
 * Contrôle indépendant de l'échantillon : la même figurine ne vaut pas moins scellée qu'en boîte,
 * ni moins en boîte que loose. Sinon l'échantillon est suspect et le prix est retiré.
 */
export function checkPlausibility(
  estimate: PriceEstimate,
  packaging: Packaging,
  others: { packaging: Packaging; price: number }[],
): PriceEstimate {
  if (estimate.suggestedPrice === null) return estimate;
  for (const lower of ["BOITE", "LOOSE"] as const) {
    if (PACKAGING_RANK[lower] >= PACKAGING_RANK[packaging]) continue;
    const prices = others.filter((o) => o.packaging === lower).map((o) => o.price).sort((a, b) => a - b);
    if (prices.length < MIN_COMPARABLES) continue;
    const reference = round2(quantile(prices, 0.5));
    if (estimate.median < reference) {
      return {
        ...estimate,
        confidence: "low",
        suggestedPrice: null,
        implausible:
          `Prix incohérent : médiane ${estimate.median} ${estimate.currency} pour la figurine ${PACKAGING_LABEL[packaging]}, ` +
          `inférieure à celle de la même figurine ${PACKAGING_LABEL[lower]} (${reference} ${estimate.currency}, ${prices.length} annonces).`,
      };
    }
  }
  return estimate;
}

export interface PricingEngineOptions {
  sources: PriceSource[];
  judge: ComparableJudge;
  currency: string;
  onSourceError?: (source: string, error: unknown) => void;
}

export interface PricingEngine {
  estimate(target: PricingTarget): Promise<PriceEstimate>;
}

/** Requête de secours, plus large : le tri écarte ensuite ce qui n'est pas la même figurine. */
function fallbackQuery(target: PricingTarget): string {
  return ["GI Joe", target.character, target.year ?? ""].filter(Boolean).join(" ");
}

/**
 * Ne retient que les annonces de la même figurine (personnage, version, conditionnement) ;
 * pièces, accessoires, véhicules, lots et autres personnages sont écartés. Avec moins de
 * MIN_COMPARABLES annonces valides, l'estimation revient sans prix (`confidence: "low"`).
 * Les ventes réussies priment sur les annonces actives. Une source en panne n'arrête pas les autres.
 */
export function createPricingEngine(options: PricingEngineOptions): PricingEngine {
  async function search(query: string): Promise<Comparable[]> {
    const settled = await Promise.allSettled(options.sources.map((source) => source.search(query)));
    const all: Comparable[] = [];
    const failures: unknown[] = [];
    settled.forEach((result, index) => {
      if (result.status === "fulfilled") {
        all.push(...result.value);
      } else {
        failures.push(result.reason);
        options.onSourceError?.(options.sources[index]?.name ?? "?", result.reason);
      }
    });
    if (failures.length === options.sources.length && failures.length > 0) throw failures[0];
    return all;
  }

  return {
    async estimate(target) {
      const seen = new Set<string>();
      const valid: Comparable[] = [];
      const others: { packaging: Packaging; price: number }[] = [];
      let rejected = 0;
      for (const query of new Set([target.query, fallbackQuery(target)])) {
        const fresh = (await search(query)).filter((c) => {
          const key = listingKey(c.url);
          return !seen.has(key) && Boolean(seen.add(key));
        });
        // Les garde-fous sans LLM passent d'abord : moins de titres à faire juger.
        const named = fresh.filter(
          (c) =>
            namesCharacter(target.character, c.title) &&
            isOriginal(target, c.title) &&
            confirmsEdition(target, c.title),
        );
        const candidates = named.slice(0, MAX_JUDGED);
        const judgements = await options.judge.judge(
          target,
          candidates.map((c) => c.title),
        );
        const kept = candidates.filter((c, index) => {
          const judgement = judgements[index];
          return judgement !== undefined && isValidComparable(target, c, judgement);
        });
        valid.push(...kept);
        candidates.forEach((c, index) => {
          const judgement = judgements[index];
          if (!judgement || judgement.damaged || !isSameFigure(target, c, judgement)) return;
          const packaging = provenPackaging(c, judgement);
          if (packaging && packaging !== target.packaging) others.push({ packaging, price: c.price });
        });
        rejected += fresh.length - kept.length;
        // Une cible scellée ou en boîte a aussi besoin d'annonces moins cotées pour le contrôle de plausibilité.
        if (valid.length >= MIN_COMPARABLES && (target.packaging === "LOOSE" || others.length >= MIN_COMPARABLES)) break;
      }

      const sold = valid.filter((c) => c.kind === "sold");
      const sample = sold.length >= MIN_SOLD_SAMPLE ? sold : valid;
      return checkPlausibility(
        computeEstimate(sample, target.condition, options.currency, rejected),
        target.packaging,
        others,
      );
    },
  };
}
