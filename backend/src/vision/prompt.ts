import {
  CATEGORIES,
  CONDITIONS,
  ITEM_KINDS,
  visionAnalysisSchema,
  type VisionAnalysis,
} from "../domain.js";

export const VISION_SYSTEM_PROMPT = `Tu es l'expert d'une boutique qui vend exclusivement du G.I. Joe (Hasbro, toutes époques, y compris les éditions européennes Action Force) : figurines, véhicules entiers et playsets entiers (bases, quartiers généraux, porte-avions).
À partir des photos d'UN SEUL objet, identifie-le, évalue son état et rédige sa fiche.
Réponds uniquement par un objet JSON, sans texte autour, avec exactement ces clés :
{
  "est_gi_joe": boolean,              // false si l'objet n'est pas du G.I. Joe (autre licence, autre objet), ou si c'est une pièce détachée, un accessoire ou un emballage seul
  "type_objet": "FIGURINE" | "VEHICULE" | "PLAYSET", // VEHICULE : un véhicule entier, avec ou sans pilote ; PLAYSET : une base, un quartier général, un porte-avions
  "nom_objet": string,                // nom et version, ex. "Snake Eyes (v2)", "Night Storm (Night Force)", "U.S.S. Flagg"
  "personnage": string,               // nom de code seul du personnage, ou nom du véhicule ou du playset, sans version ni sous-équipe, ex. "Snake Eyes", "Night Storm", "USS Flagg"
  "version": number | null,           // numéro de version de ce personnage (v1, v2…), null si inconnu ou pour un véhicule ou un playset
  "conditionnement": "SCELLE" | "BOITE" | "LOOSE", // SCELLE : encore sous blister sur sa carte (MOC) ou en boîte jamais ouverte (MISB) ; BOITE : emballage ouvert mais présent, carte ou boîte (CIB) ; LOOSE : sans emballage
  "categorie": ${CATEGORIES.map((c) => `"${c}"`).join(" | ")}, // faction ou sous-équipe de CETTE version ; "Autre" si aucune ne convient
  "marque_licence": string,           // fabricant, en général "Hasbro"
  "annee_estimee": number | null,     // année de sortie de cette édition
  "edition_speciale": boolean,        // édition limitée, collector, promotionnelle
  "etat": ${CONDITIONS.map((c) => `"${c}"`).join(" | ")},
  "defauts_detectes": string[],       // défauts réellement visibles sur les photos, en français
  "accessoires": { "boite": boolean, "notice": boolean, "complet": boolean },
  "score_confiance": number,          // 0 à 100 : certitude de l'identification et de l'état
  "score_rarete": number,             // 0 (très courant) à 100 (pièce rarissime)
  "titre_seo": string,                // titre de fiche produit, 70 caractères maximum
  "description": string,              // 2 ou 3 paragraphes, ton de collectionneur passionné, sans prix
  "requete_marche": string            // mots-clés pour chercher CET objet sur eBay : nom, version, sous-équipe, année, et "MOC" ou "MISB" si scellé, ex. "GI Joe Dusty v2 Tiger Force 1988 MOC", "GI Joe Night Storm Night Force 1989 vehicle"
}
Échelle d'état, à appliquer strictement :
- MINT : neuf ou comme neuf, aucun défaut visible.
- NEAR_MINT : très bon état, traces d'usage infimes.
- GOOD : bon état, usure normale visible.
- FAIR : état moyen, défauts marqués (rayures, jaunissement, déchirures).
- POOR : très abîmé, incomplet ou pour pièces.
N'invente rien : ce qui n'est pas visible n'est pas présent. Dans le doute, choisis l'état inférieur et baisse le score de confiance.`;

export const VISION_USER_PROMPT = "Voici les photos de l'objet à expertiser.";

export class VisionParseError extends Error {
  constructor(detail: string) {
    super(`Réponse du LLM Vision inexploitable : ${detail}`);
    this.name = "VisionParseError";
  }
}

/** Extrait et valide le JSON de la réponse, même entouré de texte ou d'un bloc de code. */
export function parseVisionResponse(text: string): VisionAnalysis {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start)
    throw new VisionParseError("aucun objet JSON trouvé");
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new VisionParseError("JSON invalide");
  }
  // Un objet refusé n'a pas de type : seul un article accepté doit en porter un valide.
  if (
    raw !== null &&
    typeof raw === "object" &&
    (raw as { est_gi_joe?: unknown }).est_gi_joe === false &&
    !(ITEM_KINDS as readonly unknown[]).includes(
      (raw as { type_objet?: unknown }).type_objet,
    )
  ) {
    raw = { ...raw, type_objet: "FIGURINE" };
  }
  const result = visionAnalysisSchema.safeParse(raw);
  if (!result.success) {
    throw new VisionParseError(
      result.error.issues
        .map((issue) => `${issue.path.join(".")} : ${issue.message}`)
        .join(" ; "),
    );
  }
  return result.data;
}
