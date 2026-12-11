import { describe, expect, it } from "vitest";
import { generateSku, nameCode, uniqueId } from "../src/sku/sku.js";

describe("nameCode", () => {
  it.each([
    ["Pokémon Red", "PKMNRED"],
    ["Game Boy", "GAMEBOY"],
    ["The Legend of Zelda: Ocarina of Time", "THELGNDOFZ"],
    ["!!!", "OBJET"],
  ])("%s -> %s", (name, code) => {
    expect(nameCode(name)).toBe(code);
  });
});

describe("generateSku", () => {
  const input = {
    category: "Jeux vidéo",
    year: 1996,
    name: "Pokémon Red",
    condition: "NEAR_MINT",
    sourceId: "drive-file-1",
  } as const;

  it("suit le format [CAT]-[ANNEE]-[CODE_NOM]-[ETAT]-[ID]", () => {
    expect(generateSku(input)).toMatch(/^JV-1996-PKMNRED-NM-[0-9A-Z]{4}$/);
  });

  it("est déterministe pour une même source et distinct entre deux sources", () => {
    expect(generateSku(input)).toBe(generateSku({ ...input }));
    expect(uniqueId("drive-file-1")).not.toBe(uniqueId("drive-file-2"));
  });

  it("utilise 0000 quand l'année est inconnue", () => {
    expect(generateSku({ ...input, year: null })).toMatch(/^JV-0000-/);
  });
});
