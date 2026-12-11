import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { cutOut, GeminiHeroArtist } from "../src/hero/artist.js";

/** Carré vert sur fond magenta, comme le rend le modèle d'image. */
async function drawing(background = "#e0209a", size = 100): Promise<Buffer> {
  return sharp({ create: { width: size, height: size, channels: 3, background } })
    .composite([
      {
        input: await sharp({
          create: { width: 40, height: 60, channels: 3, background: "#2f6a2f" },
        })
          .png()
          .toBuffer(),
        left: 30,
        top: 20,
      },
    ])
    .png()
    .toBuffer();
}

describe("personnage détouré", () => {
  it("rend le fond transparent et rogne autour du personnage", async () => {
    const cut = await cutOut(await drawing());
    expect(cut).not.toBeNull();
    const { data, info } = await sharp(cut ?? Buffer.alloc(0)).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([40, 60, 4]);
    expect(data[3]).toBe(255);
  });

  it("écarte une image sans fond uni ou sans personnage", async () => {
    const photo = await sharp({
      create: { width: 60, height: 60, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 80 } },
    })
      .png()
      .toBuffer();
    expect(await cutOut(photo)).toBeNull();
    const empty = await sharp({ create: { width: 60, height: 60, channels: 3, background: "#ff00ff" } })
      .png()
      .toBuffer();
    expect(await cutOut(empty)).toBeNull();
  });

  it("demande le dessin à Gemini à partir de la photo et renvoie un PNG détouré", async () => {
    const drawn = (await drawing()).toString("base64");
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: drawn } }] } }],
          }),
        ),
    );
    const artist = new GeminiHeroArtist({ apiKey: "clé", fetchImpl });
    const hero = await artist.draw({ filename: "face.jpg", mimeType: "image/jpeg", data: Buffer.from("jpg") });
    expect(hero?.mimeType).toBe("image/png");
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("gemini-2.5-flash-image:generateContent");
    expect(String(fetchImpl.mock.calls[0]?.[1]?.body)).toContain(Buffer.from("jpg").toString("base64"));
  });

  it("renvoie null quand Gemini ne rend pas d'image", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "non" }] } }] })),
    );
    const artist = new GeminiHeroArtist({ apiKey: "clé", fetchImpl });
    expect(await artist.draw({ filename: "f.jpg", mimeType: "image/jpeg", data: Buffer.from("x") })).toBeNull();
  });
});
