import { describe, expect, it, vi } from "vitest";
import {
  GeminiVisionClient,
  OpenAiVisionClient,
} from "../src/vision/client.js";
import { parseVisionResponse, VisionParseError } from "../src/vision/prompt.js";
import { SAMPLE_ANALYSIS } from "../src/testing/fakes.js";

const image = {
  filename: "face.png",
  mimeType: "image/png",
  data: Buffer.from("png"),
};

describe("parseVisionResponse", () => {
  it("accepte un JSON entouré d'un bloc de code", () => {
    const text = "```json\n" + JSON.stringify(SAMPLE_ANALYSIS) + "\n```";
    expect(parseVisionResponse(text)).toEqual(SAMPLE_ANALYSIS);
  });

  it("applique les valeurs par défaut et normalise les scores", () => {
    const analysis = parseVisionResponse(
      JSON.stringify({
        est_gi_joe: true,
        type_objet: "FIGURINE",
        nom_objet: "Objet mystère",
        categorie: "Catégorie inconnue",
        etat: "GOOD",
        annee_estimee: "inconnue",
        score_confiance: "41.6",
        score_rarete: 10,
        titre_seo: "Objet mystère",
        description: "Un objet.",
        requete_marche: "objet mystère",
      }),
    );
    expect(analysis).toMatchObject({
      categorie: "Autre",
      annee_estimee: null,
      score_confiance: 42,
      defauts_detectes: [],
      accessoires: { boite: false, notice: false, complet: false },
    });
  });

  it("rejette un article G.I. Joe au type absent ou inconnu, sans le classer en figurine", () => {
    for (const type_objet of [undefined, "ROBOT"]) {
      const text = JSON.stringify({ ...SAMPLE_ANALYSIS, type_objet });
      expect(() => parseVisionResponse(text)).toThrow(VisionParseError);
    }
  });

  it("lit un objet refusé même sans type", () => {
    const text = JSON.stringify({
      ...SAMPLE_ANALYSIS,
      est_gi_joe: false,
      type_objet: undefined,
    });
    expect(parseVisionResponse(text).est_gi_joe).toBe(false);
  });

  it("rejette un état hors de l'échelle stricte", () => {
    const text = JSON.stringify({ ...SAMPLE_ANALYSIS, etat: "EXCELLENT" });
    expect(() => parseVisionResponse(text)).toThrow(VisionParseError);
  });

  it("rejette une réponse sans JSON", () => {
    expect(() =>
      parseVisionResponse("Je ne peux pas analyser cette image."),
    ).toThrow(VisionParseError);
  });
});

describe("OpenAiVisionClient", () => {
  const reply = (content: string) =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
    });

  it("envoie les images en base64 et redemande une réponse mal formée", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply("désolé"))
      .mockResolvedValueOnce(reply(JSON.stringify(SAMPLE_ANALYSIS)));
    const client = new OpenAiVisionClient({ apiKey: "cle-de-test", fetchImpl });

    await expect(client.analyze([image])).resolves.toEqual(SAMPLE_ANALYSIS);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)) as {
      messages: { content: { image_url?: { url: string } }[] }[];
    };
    expect(body.messages[1]?.content[1]?.image_url?.url).toBe(
      `data:image/png;base64,${image.data.toString("base64")}`,
    );
  });
});

describe("GeminiVisionClient", () => {
  it("envoie les images en inlineData et lit le texte de la réponse", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify(SAMPLE_ANALYSIS) }] } },
          ],
        }),
        { status: 200 },
      ),
    );
    const client = new GeminiVisionClient({ apiKey: "cle-de-test", fetchImpl });

    await expect(client.analyze([image])).resolves.toEqual(SAMPLE_ANALYSIS);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent",
    );
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "cle-de-test",
    );
    const body = JSON.parse(String(init?.body)) as {
      contents: {
        parts: { inlineData?: { mimeType: string; data: string } }[];
      }[];
    };
    expect(body.contents[0]?.parts[0]?.inlineData).toEqual({
      mimeType: "image/png",
      data: image.data.toString("base64"),
    });
  });

  it("écarte les GIF, que Gemini n'accepte pas", async () => {
    const gif = {
      filename: "anim.gif",
      mimeType: "image/gif",
      data: Buffer.from("gif"),
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify(SAMPLE_ANALYSIS) }] } },
          ],
        }),
        { status: 200 },
      ),
    );
    const client = new GeminiVisionClient({ apiKey: "cle-de-test", fetchImpl });

    await client.analyze([gif, image]);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)) as {
      contents: { parts: { inlineData?: { mimeType: string } }[] }[];
    };
    expect(
      body.contents[0]?.parts.map((part) => part.inlineData?.mimeType),
    ).toEqual(["image/png", undefined]);

    await expect(client.analyze([gif])).rejects.toThrow("GIF");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
