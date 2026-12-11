import type {
  Comparable,
  Condition,
  Packaging,
  PriceEstimate,
  PricingTarget,
} from "../domain.js";
import {
  confirmsEdition,
  isOriginal,
  isSameFigure,
  isValidComparable,
  judgeReferenceTitle,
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
  return comparables.filter(
    (c) => c.price >= q1 - margin && c.price <= q3 + margin,
  );
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Arrondi commercial ; la marge compense le bruit des multiplications flottantes (220,4999… pour 220,5). */
function roundPrice(value: number): number {
  const exact = value + 1e-9;
  return exact >= 20
    ? Math.round(exact)
    : Math.max(0.5, Math.round(exact * 2) / 2);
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
  const askingPriceDiscount = kept.every((c) => c.kind === "sold")
    ? 0
    : ASKING_PRICE_DISCOUNT;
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
    suggestedPrice: enough
      ? roundPrice(median * coefficient * (1 - askingPriceDiscount))
      : null,
    sampleSize: kept.length,
    rejectedCount,
    references,
  };
}

/** Poids du prix de référence face à la médiane des places de marché. */
export const REFERENCE_WEIGHT = 2 / 3;
/** Au-delà de cet écart (du simple au double), les places de marché contredisent la référence. */
export const MAX_REFERENCE_GAP = 2;
/** Nombre de prix de référence suffisant pour chiffrer sans les places de marché. */
export const MIN_REFERENCES = 2;

/**
 * Combine les prix de référence (marchand spécialisé validé) et ceux des places de marché.
 * Les deux concordent : moyenne pondérée, la référence pesant REFERENCE_WEIGHT.
 * Ils divergent ou le marché manque : la référence seule si elle compte MIN_REFERENCES prix, sinon aucun prix.
 */
export function combineEstimate(
  references: Comparable[],
  market: Comparable[],
  condition: Condition,
  currency: string,
  rejectedCount = 0,
): PriceEstimate {
  const marketEstimate = computeEstimate(
    market,
    condition,
    currency,
    rejectedCount,
  );
  if (references.length === 0) return marketEstimate;

  const prices = references.map((c) => c.price).sort((a, b) => a - b);
  const reference = round2(quantile(prices, 0.5));
  const marketUsable = marketEstimate.suggestedPrice !== null;
  const gap = marketUsable
    ? Math.max(
        marketEstimate.median / reference,
        reference / marketEstimate.median,
      )
    : 1;
  const agrees = marketUsable && gap <= MAX_REFERENCE_GAP;
  const alone = !agrees && references.length >= MIN_REFERENCES;
  const all = agrees ? [...references, ...removeOutliers(market)] : references;
  const allPrices = all.map((c) => c.price).sort((a, b) => a - b);
  const marketShare = agrees
    ? (1 - REFERENCE_WEIGHT) * marketEstimate.median
    : 0;
  const median = agrees
    ? REFERENCE_WEIGHT * reference + marketShare
    : reference;
  const askingPriceDiscount =
    (marketEstimate.askingPriceDiscount * marketShare) / median;
  const coefficient = CONDITION_COEFFICIENTS[condition];
  const priced = agrees || alone;
  const closest = (list: Comparable[]) =>
    [...list].sort(
      (a, b) => Math.abs(a.price - median) - Math.abs(b.price - median),
    );
  return {
    confidence: priced ? "ok" : "low",
    currency,
    low: round2(allPrices[0] ?? 0),
    median: round2(median),
    high: round2(allPrices.at(-1) ?? 0),
    conditionCoefficient: coefficient,
    askingPriceDiscount,
    suggestedPrice: priced
      ? roundPrice(median * coefficient * (1 - askingPriceDiscount))
      : null,
    ...(priced
      ? {}
      : {
          implausible: marketUsable
            ? `Prix incohérent : médiane des places de marché ${marketEstimate.median} ${currency}, contre un seul prix de référence à ${reference} ${currency}.`
            : `Un seul prix de référence (${reference} ${currency}) et trop peu d'annonces de la même figurine dans le même conditionnement.`,
        }),
    reference: {
      median: reference,
      count: references.length,
      usedAlone: alone,
    },
    sampleSize: all.length,
    rejectedCount: rejectedCount + (agrees ? 0 : market.length),
    references: [
      ...closest(references),
      ...(agrees ? closest(marketEstimate.references) : []),
    ].slice(0, 3),
  };
}

const PACKAGING_RANK: Record<Packaging, number> = {
  LOOSE: 0,
  BOITE: 1,
  SCELLE: 2,
};
const PACKAGING_LABEL: Record<Packaging, string> = {
  LOOSE: "loose",
  BOITE: "en boîte",
  SCELLE: "scellée",
};

/** Au-delà de cet écart entre le moins cher et le plus cher, l'échantillon mêle des objets différents (pièce seule et objet entier). */
export const MAX_PRICE_SPREAD = 5;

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
  // L'écart se mesure aussi sur la fourchette finale, prix de référence compris.
  if (
    !estimate.reference?.usedAlone &&
    estimate.high > MAX_PRICE_SPREAD * estimate.low
  ) {
    return {
      ...estimate,
      confidence: "low",
      suggestedPrice: null,
      implausible:
        `Prix incohérents : de ${estimate.low} à ${estimate.high} ${estimate.currency} pour des annonces censées vendre le même objet. ` +
        `Certaines ne vendent sans doute qu'une pièce.`,
    };
  }
  for (const lower of ["BOITE", "LOOSE"] as const) {
    if (PACKAGING_RANK[lower] >= PACKAGING_RANK[packaging]) continue;
    const prices = others
      .filter((o) => o.packaging === lower)
      .map((o) => o.price)
      .sort((a, b) => a - b);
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
  return ["GI Joe", target.character, target.year ?? ""]
    .filter(Boolean)
    .join(" ");
}

/**
 * Ne retient que les annonces de la même figurine (personnage, version, conditionnement) ;
 * pièces, accessoires, véhicules, lots et autres personnages sont écartés. Avec moins de
 * MIN_COMPARABLES annonces valides, l'estimation revient sans prix (`confidence: "low"`).
 * Les prix de référence d'un marchand spécialisé pèsent plus que les places de marché (voir combineEstimate).
 * Les ventes réussies priment sur les annonces actives. Une source en panne n'arrête pas les autres.
 */
export function createPricingEngine(
  options: PricingEngineOptions,
): PricingEngine {
  async function search(query: string): Promise<Comparable[]> {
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
        options.onSourceError?.(
          options.sources[index]?.name ?? "?",
          result.reason,
        );
      }
    });
    if (failures.length === options.sources.length && failures.length > 0)
      throw failures[0];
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
        // Les titres du marchand de référence sont structurés : triés sans LLM, avant les autres.
        const candidates = [
          ...named.filter((c) => c.reference),
          ...named.filter((c) => !c.reference),
        ].slice(0, MAX_JUDGED);
        const referenceCount = candidates.filter((c) => c.reference).length;
        const judgements = [
          ...candidates
            .slice(0, referenceCount)
            .map((c) => judgeReferenceTitle(target, c.title, c.referenceKind)),
          ...(await options.judge.judge(
            target,
            candidates.slice(referenceCount).map((c) => c.title),
          )),
        ];
        const kept = candidates.filter((c, index) => {
          const judgement = judgements[index];
          return (
            judgement !== undefined && isValidComparable(target, c, judgement)
          );
        });
        valid.push(...kept);
        candidates.forEach((c, index) => {
          const judgement = judgements[index];
          if (
            !judgement ||
            judgement.damaged ||
            !isSameFigure(target, c, judgement)
          )
            return;
          const packaging = provenPackaging(c, judgement);
          if (packaging && packaging !== target.packaging)
            others.push({ packaging, price: c.price });
        });
        rejected += fresh.length - kept.length;
        // La requête large suit tant qu'il manque des prix de référence, ou des annonces moins cotées
        // pour le contrôle de plausibilité d'une cible scellée ou en boîte.
        if (
          valid.filter((c) => !c.reference).length >= MIN_COMPARABLES &&
          valid.filter((c) => c.reference).length >= MIN_REFERENCES &&
          (target.packaging === "LOOSE" || others.length >= MIN_COMPARABLES)
        )
          break;
      }

      const market = valid.filter((c) => !c.reference);
      const sold = market.filter((c) => c.kind === "sold");
      const sample = sold.length >= MIN_SOLD_SAMPLE ? sold : market;
      // Pièces et objet entier portent souvent le même titre. Pour un véhicule ou un playset, l'écart se mesure
      // avant le retrait des valeurs aberrantes, qui écarterait sinon le seul objet entier.
      const prices = (
        target.kind === "FIGURINE" ? removeOutliers(sample) : market
      ).map((c) => c.price);
      const mixed =
        prices.length > 0 &&
        Math.max(...prices) > MAX_PRICE_SPREAD * Math.min(...prices);
      // Un échantillon mêlé ne compte pas : seuls les prix de référence peuvent encore chiffrer l'objet.
      const estimate = checkPlausibility(
        combineEstimate(
          valid.filter((c) => c.reference),
          mixed ? [] : sample,
          target.condition,
          options.currency,
          rejected,
        ),
        target.packaging,
        others,
      );
      return mixed && estimate.suggestedPrice === null
        ? {
            ...estimate,
            implausible:
              `Prix incohérents : de ${Math.min(...prices)} à ${Math.max(...prices)} ${estimate.currency} pour des annonces censées vendre le même objet. ` +
              `Certaines ne vendent sans doute qu'une pièce.`,
          }
        : estimate;
    },
  };
}
