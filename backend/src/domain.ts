import { z } from "zod";

export const CONDITIONS = [
  "MINT",
  "NEAR_MINT",
  "GOOD",
  "FAIR",
  "POOR",
] as const;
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
export const PACKAGINGS = ["SCELLE", "BOITE", "LOOSE"] as const;
export type Packaging = (typeof PACKAGINGS)[number];

/** Ce que la boutique vend : une figurine, un véhicule entier ou un playset entier (base, QG, porte-avions). */
export const ITEM_KINDS = ["FIGURINE", "VEHICULE", "PLAYSET"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const visionAnalysisSchema = z.object({
  /** La boutique ne vend que du G.I. Joe : tout autre objet, ou une pièce détachée seule, est refusé. */
  est_gi_joe: z.boolean(),
  /** Sans repli : un type inconnu sur un article G.I. Joe fait refuser la réponse plutôt que de le classer en figurine. */
  type_objet: z.enum(ITEM_KINDS),
  nom_objet: z.string().trim().min(1),
  /** Nom de code du personnage, ou nom du véhicule ou du playset, sans version ni sous-équipe : sert à vérifier les comparables de prix. */
  personnage: z.string().trim().default(""),
  version: z.coerce.number().int().min(1).max(99).nullable().catch(null),
  /** SCELLE : jamais ouverte (MOC, MISB). BOITE : ouverte, avec sa carte ou sa boîte (CIB). LOOSE : sans emballage. */
  conditionnement: z.enum(PACKAGINGS).catch("LOOSE"),
  categorie: z.enum(CATEGORIES).catch("Autre"),
  marque_licence: z.string().trim().default(""),
  annee_estimee: z.coerce
    .number()
    .int()
    .min(1850)
    .max(2100)
    .nullable()
    .catch(null),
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
  /** Prix d'un marchand spécialisé validé par Nizar : pèse plus qu'une annonce de place de marché. */
  reference?: boolean;
  /** Rayon du marchand de référence : figurine, ou véhicule (qui couvre aussi ses playsets). */
  referenceKind?: "FIGURINE" | "VEHICULE";
}

/** Ce qu'un comparable doit être pour compter : le même objet, du même type, dans le même conditionnement. */
export interface PricingTarget {
  query: string;
  kind: ItemKind;
  /** Nom de code du personnage, ou nom du véhicule ou du playset. */
  character: string;
  version: number | null;
  year: number | null;
  faction: string;
  packaging: Packaging;
  complete: boolean;
  condition: Condition;
}

export interface PriceEstimate {
  /** `low` : trop peu de comparables valides, aucun prix n'est proposé. */
  confidence: "ok" | "low";
  currency: string;
  low: number;
  median: number;
  high: number;
  conditionCoefficient: number;
  /** Décote appliquée quand l'échantillon contient des prix demandés (0 s'il n'a que des ventes). */
  askingPriceDiscount: number;
  suggestedPrice: number | null;
  /** Renseigné quand le prix est retiré pour incohérence : la raison, à montrer au valideur. */
  implausible?: string;
  /** Prix de référence (marchand spécialisé) de la même figurine, quand il en existe. */
  reference?: { median: number; count: number; usedAlone: boolean };
  /** Nombre de comparables valides retenus. */
  sampleSize: number;
  /** Annonces écartées : autre personnage, autre version, autre conditionnement, pièce, véhicule, lot. */
  rejectedCount: number;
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
