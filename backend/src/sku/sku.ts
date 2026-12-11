import { createHash } from "node:crypto";
import type { Category, Condition } from "../domain.js";

export const CATEGORY_CODES: Record<Category, string> = {
  "G.I. Joe": "JOE",
  Cobra: "COB",
  "Tiger Force": "TIG",
  "Python Patrol": "PYT",
  "Night Force": "NGT",
  Dreadnoks: "DRD",
  "Iron Grenadiers": "IRG",
  "Slaughter's Marauders": "SLM",
  "Battleforce 2000": "BF2",
  "Sky Patrol": "SKY",
  "Eco-Warriors": "ECO",
  "Ninja Force": "NJF",
  "Star Brigade": "STB",
  "Oktober Guard": "OKT",
  "Action Force": "ACF",
  Autre: "DIV",
};

export const CONDITION_CODES: Record<Condition, string> = {
  MINT: "MT",
  NEAR_MINT: "NM",
  GOOD: "GD",
  FAIR: "FR",
  POOR: "PR",
};

const NAME_CODE_LENGTH = 10;

/** « Snake Eyes » -> `SNKEYES` : mots longs privés de leurs voyelles internes, 10 caractères au plus. */
export function nameCode(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  const code = words
    .map((word) =>
      word.length > 4
        ? word.charAt(0) + word.slice(1).replace(/[AEIOUY]/g, "")
        : word,
    )
    .join("")
    .slice(0, NAME_CODE_LENGTH);
  return code || "OBJET";
}

/** Identifiant court dérivé de la source (ID Drive) : le même dépôt donne toujours le même SKU. */
export function uniqueId(sourceId: string): string {
  const digest = createHash("sha256").update(sourceId).digest();
  return (digest.readUInt32BE(0) % 36 ** 4)
    .toString(36)
    .toUpperCase()
    .padStart(4, "0");
}

export interface SkuInput {
  category: Category;
  year: number | null;
  name: string;
  condition: Condition;
  sourceId: string;
}

/** Format `[CAT]-[ANNEE]-[CODE_NOM]-[ETAT]-[ID_UNIQUE]`, ex. `JOE-1985-SNKEYESV2-NM-0A42`. */
export function generateSku(input: SkuInput): string {
  return [
    CATEGORY_CODES[input.category],
    input.year === null ? "0000" : String(input.year),
    nameCode(input.name),
    CONDITION_CODES[input.condition],
    uniqueId(input.sourceId),
  ].join("-");
}
