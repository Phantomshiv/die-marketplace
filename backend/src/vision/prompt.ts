import { CATEGORIES, CONDITIONS, visionAnalysisSchema, type VisionAnalysis } from "../domain.js";

export const VISION_SYSTEM_PROMPT = `Tu es l'expert d'une boutique d'objets rétro et de collection (jeux vidéo, consoles, jouets, vinyles, cartes, figurines).
À partir des photos d'UN SEUL objet, identifie-le, évalue son état et rédige sa fiche.
Réponds uniquement par un objet JSON, sans texte autour, avec exactement ces clés :
{
  "nom_objet": string,                // nom précis, avec la version ou la région si visible
  "categorie": ${CATEGORIES.map((c) => `"${c}"`).join(" | ")},
  "marque_licence": string,           // marque ou licence, "" si inconnue
  "annee_estimee": number | null,     // année de sortie de cette édition
  "edition_speciale": boolean,        // édition limitée, collector, promotionnelle
  "etat": ${CONDITIONS.map((c) => `"${c}"`).join(" | ")},
  "defauts_detectes": string[],       // défauts réellement visibles sur les photos, en français
  "accessoires": { "boite": boolean, "notice": boolean, "complet": boolean },
  "score_confiance": number,          // 0 à 100 : certitude de l'identification et de l'état
  "score_rarete": number,             // 0 (très courant) à 100 (pièce rarissime)
  "titre_seo": string,                // titre de fiche produit, 70 caractères maximum
  "description": string,              // 2 ou 3 paragraphes, ton de collectionneur passionné, sans prix
  "requete_marche": string            // mots-clés pour chercher cet objet sur eBay (nom, plateforme, région)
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
  if (start === -1 || end <= start) throw new VisionParseError("aucun objet JSON trouvé");
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new VisionParseError("JSON invalide");
  }
  const result = visionAnalysisSchema.safeParse(raw);
  if (!result.success) {
    throw new VisionParseError(
      result.error.issues.map((issue) => `${issue.path.join(".")} : ${issue.message}`).join(" ; "),
    );
  }
  return result.data;
}
