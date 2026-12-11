import { ownerTag } from "../shopify/collections.js";
import type {
  Condition,
  ItemKind,
  ListingContent,
  PriceEstimate,
  VisionAnalysis,
} from "../domain.js";

export const CONDITION_LABELS: Record<Condition, string> = {
  MINT: "Neuf / Mint",
  NEAR_MINT: "Très bon état",
  GOOD: "Bon état",
  FAIR: "État moyen",
  POOR: "Pour pièces",
};

export const PRODUCT_TYPES: Record<ItemKind, string> = {
  FIGURINE: "Figurine G.I. Joe",
  VEHICULE: "Véhicule G.I. Joe",
  PLAYSET: "Playset G.I. Joe",
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatPrice(amount: number, currency: string): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(
    amount,
  );
}

function yesNo(value: boolean): string {
  return value ? "oui" : "non";
}

/** Description HTML : texte du LLM (échappé), puis sections transparence sur l'état et sur le prix. */
export function buildDescriptionHtml(
  analysis: VisionAnalysis,
  estimate: PriceEstimate,
): string {
  const paragraphs = analysis.description
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`);

  const defects =
    analysis.defauts_detectes.length > 0
      ? `<ul>${analysis.defauts_detectes.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>`
      : "<p>Aucun défaut visible sur les photos.</p>";
  const { accessoires } = analysis;

  return [
    ...paragraphs,
    "<h3>Transparence sur l'état</h3>",
    `<p><strong>État : ${CONDITION_LABELS[analysis.etat]}</strong> (${analysis.etat}). ` +
      `Boîte : ${yesNo(accessoires.boite)}, notice : ${yesNo(accessoires.notice)}, ` +
      `complet : ${yesNo(accessoires.complet)}.</p>`,
    defects,
    "<p>État évalué sur photos avec l'aide d'une IA, puis validé par notre équipe. " +
      "Les photos font partie de la description.</p>",
    ...(estimate.confidence === "ok"
      ? [
          "<h3>Notre estimation</h3>",
          `<p>Prix relevés sur ${estimate.sampleSize} exemplaires identiques, dans le même conditionnement : de ` +
            `${formatPrice(estimate.low, estimate.currency)} à ${formatPrice(estimate.high, estimate.currency)}, ` +
            `médiane ${formatPrice(estimate.median, estimate.currency)}.</p>`,
        ]
      : []),
  ].join("\n");
}

/** Posé sur une fiche sans prix fiable : elle ne peut pas être publiée tant que son prix est nul. */
export const PRICE_TO_CHECK_TAG = "Prix à vérifier";

export function buildListing(
  analysis: VisionAnalysis,
  estimate: PriceEstimate,
  sku: string,
  owner?: string,
): ListingContent {
  const tags = [
    analysis.categorie,
    analysis.etat,
    ...(analysis.marque_licence ? [analysis.marque_licence] : []),
    ...(analysis.annee_estimee === null
      ? []
      : [`Années ${Math.floor(analysis.annee_estimee / 10) * 10}`]),
    ...(analysis.edition_speciale ? ["Édition spéciale"] : []),
    ...(analysis.accessoires.complet ? ["Complet"] : []),
    ...(owner ? [ownerTag(owner)] : []),
    ...(estimate.confidence === "low" ? [PRICE_TO_CHECK_TAG] : []),
  ];
  return {
    sku,
    title: analysis.titre_seo,
    descriptionHtml: buildDescriptionHtml(analysis, estimate),
    vendor: analysis.marque_licence || "Hasbro",
    productType: PRODUCT_TYPES[analysis.type_objet],
    tags: [...new Set(tags)],
    ...(owner ? { owner } : {}),
  };
}
