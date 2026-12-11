import type { Comparable, Condition, PriceEstimate } from "../domain.js";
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

const MIN_COMPARABLES = 3;
/** En dessous de ce nombre de ventes réussies, les annonces actives complètent l'échantillon. */
const MIN_SOLD_SAMPLE = 5;

export class NoComparablesError extends Error {
  constructor(query: string, found: number) {
    super(
      `Pas assez de comparables pour « ${query} » (${found} trouvé(s), ${MIN_COMPARABLES} requis).`,
    );
    this.name = "NoComparablesError";
  }
}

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

const STOP_WORDS = new Set(["the", "and", "les", "des", "une", "pour", "avec", "sur"]);

function tokens(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

/** Garde les annonces dont le titre reprend au moins la moitié des mots de la requête. */
export function filterRelevant(query: string, comparables: Comparable[]): Comparable[] {
  const wanted = [...new Set(tokens(query))];
  if (wanted.length === 0) return comparables;
  return comparables.filter((comparable) => {
    const title = new Set(tokens(comparable.title));
    const hits = wanted.filter((token) => title.has(token)).length;
    return hits / wanted.length >= 0.5;
  });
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

function dedupe(comparables: Comparable[]): Comparable[] {
  const seen = new Set<string>();
  return comparables.filter((c) => {
    const key = listingKey(c.url);
    return !seen.has(key) && Boolean(seen.add(key));
  });
}

export function computeEstimate(
  comparables: Comparable[],
  condition: Condition,
  currency: string,
): PriceEstimate {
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
    currency,
    low: round2(prices[0] ?? 0),
    median: round2(median),
    high: round2(prices.at(-1) ?? 0),
    conditionCoefficient: coefficient,
    askingPriceDiscount,
    suggestedPrice: roundPrice(median * coefficient * (1 - askingPriceDiscount)),
    sampleSize: kept.length,
    references,
  };
}

export interface PricingEngineOptions {
  sources: PriceSource[];
  currency: string;
  onSourceError?: (source: string, error: unknown) => void;
}

export interface PricingEngine {
  estimate(query: string, condition: Condition): Promise<PriceEstimate>;
}

/**
 * Interroge toutes les sources ; les ventes réussies priment, les annonces actives ne servent
 * qu'à compléter un échantillon trop petit. Une source en panne n'arrête pas les autres.
 */
export function createPricingEngine(options: PricingEngineOptions): PricingEngine {
  return {
    async estimate(query, condition) {
      const settled = await Promise.allSettled(
        options.sources.map((source) => source.search(query)),
      );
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

      const relevant = dedupe(filterRelevant(query, all));
      const sold = relevant.filter((c) => c.kind === "sold");
      const sample = sold.length >= MIN_SOLD_SAMPLE ? sold : relevant;
      if (sample.length < MIN_COMPARABLES) throw new NoComparablesError(query, sample.length);
      return computeEstimate(sample, condition, options.currency);
    },
  };
}
