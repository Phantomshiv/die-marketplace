import { z } from "zod";

export const CONDITIONS = ["MINT", "NEAR_MINT", "GOOD", "FAIR", "POOR"] as const;
export type Condition = (typeof CONDITIONS)[number];

/** Factions et sous-équipes de l'univers G.I. Joe : une collection Shopify par entrée. */
export const CATEGORIES = [
  "G.I. Joe",
  "Cobra",
  "Tiger Force",
  "Python Patrol",
  "Night Force",
  "Dreadnoks",
  "Iron Grenadiers",
  "Slaughter's Marauders",
  "Battleforce 2000",
  "Sky Patrol",
  "Eco-Warriors",
  "Ninja Force",
  "Star Brigade",
  "Oktober Guard",
  "Action Force",
  "Autre",
] as const;
export type Category = (typeof CATEGORIES)[number];

const percent = z.coerce.number().min(0).max(100).transform(Math.round);

/** Sortie structurée attendue du LLM Vision. */
export const visionAnalysisSchema = z.object({
  /** La boutique ne vend que des figurines G.I. Joe : tout autre objet est refusé. */
  est_figurine_gi_joe: z.boolean(),
  nom_objet: z.string().trim().min(1),
  categorie: z.enum(CATEGORIES).catch("Autre"),
  marque_licence: z.string().trim().default(""),
  annee_estimee: z.coerce.number().int().min(1850).max(2100).nullable().catch(null),
  edition_speciale: z.boolean().default(false),
  etat: z.enum(CONDITIONS),
  defauts_detectes: z.array(z.string().trim().min(1)).default([]),
  accessoires: z
    .object({
      boite: z.boolean().default(false),
      notice: z.boolean().default(false),
      complet: z.boolean().default(false),
    })
    .default({ boite: false, notice: false, complet: false }),
  score_confiance: percent,
  score_rarete: percent,
  titre_seo: z.string().trim().min(1).max(255),
  description: z.string().trim().min(1),
  requete_marche: z.string().trim().min(1),
});
export type VisionAnalysis = z.infer<typeof visionAnalysisSchema>;

export interface ProductImage {
  filename: string;
  mimeType: string;
  data: Buffer;
}

export type ComparableKind = "sold" | "active";

export interface Comparable {
  title: string;
  price: number;
  currency: string;
  url: string;
  source: string;
  kind: ComparableKind;
}

export interface PriceEstimate {
  currency: string;
  low: number;
  median: number;
  high: number;
  conditionCoefficient: number;
  /** Décote appliquée quand l'échantillon contient des prix demandés (0 s'il n'a que des ventes). */
  askingPriceDiscount: number;
  suggestedPrice: number;
  sampleSize: number;
  /** Les 3 comparables les plus proches de la médiane. */
  references: Comparable[];
}

export interface DraftProduct {
  id: string;
  handle: string;
  adminUrl: string;
  /** Faux si le brouillon existait déjà (reprise après un échec partiel). */
  created: boolean;
  /** Étape secondaire en échec après la création : le brouillon existe, le pipeline le signale. */
  warning?: string;
}

export interface ListingContent {
  sku: string;
  title: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  tags: string[];
  /** Propriétaire de la figurine, quand elle fait partie d'une collection. */
  owner?: string;
}

export interface PipelineResult {
  itemId: string;
  itemName: string;
  /** Propriétaire de la collection dont la figurine fait partie. */
  owner?: string;
  analysis: VisionAnalysis;
  estimate: PriceEstimate;
  listing: ListingContent;
  product: DraftProduct;
}
