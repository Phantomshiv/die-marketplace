import sharp from "sharp";
import type { ProductImage } from "../domain.js";
import { requestJson, type FetchLike } from "../http/retry.js";

/** Dessine le personnage d'une fiche, détouré, pour le bandeau animé des pièces maîtresses. */
export interface HeroArtist {
  /** `null` : image inexploitable, le thème retombe sur la photo de la fiche. */
  draw(photo: ProductImage): Promise<ProductImage | null>;
}

export const HERO_PROMPT =
  "This photo shows one vintage G.I. Joe item. Produce a single image of ONLY its character " +
  "(both characters side by side if it is a 2-pack; the vehicle or playset itself if it is one), whole, " +
  "in a dynamic combat pose facing right, faithful to the exact design, colours, uniform and weapon shown " +
  "(use the painted card or box illustration if there is one, otherwise the toy itself). " +
  "Classic 1980s G.I. Joe card-art illustration style. " +
  "Background: perfectly flat pure magenta #FF00FF, no shadow, no text, no logo, no packaging, no border.";

/** Distance au fond en deçà de laquelle un pixel est transparent, puis au-delà de laquelle il est opaque. */
const KEY_NEAR = 60;
const KEY_FAR = 110;
/** Part de fond attendue : en dehors, le modèle n'a pas rendu un personnage sur fond uni. */
const MIN_BACKGROUND = 0.2;
const MAX_BACKGROUND = 0.95;
/** Part du pourtour qui doit avoir la couleur du fond pour le dire uni. */
const MIN_UNIFORM_EDGE = 0.8;
const MAX_HEIGHT = 720;

/** Rend transparent le fond uni (couleur lue sur le pourtour) et rogne ; `null` si le fond n'est pas uni. */
export async function cutOut(image: Buffer): Promise<Buffer | null> {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const pixelAt = (x: number, y: number) =>
    [0, 1, 2].map((channel) => data[(y * width + x) * 4 + channel] ?? 0);
  // Fond lu sur tout le pourtour : la médiane ignore un coin terni ou un bout de personnage qui touche le bord.
  const edge: number[][] = [];
  for (let x = 0; x < width; x += 1) edge.push(pixelAt(x, 0), pixelAt(x, height - 1));
  for (let y = 0; y < height; y += 1) edge.push(pixelAt(0, y), pixelAt(width - 1, y));
  const key = [0, 1, 2].map((channel) => {
    const values = edge.map((pixel) => pixel[channel] ?? 0).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 0;
  });
  const distance = (rgb: number[]) => Math.hypot(...rgb.map((value, i) => value - (key[i] ?? 0)));
  const uniform = edge.filter((pixel) => distance(pixel) <= KEY_NEAR).length / edge.length;
  if (uniform < MIN_UNIFORM_EDGE) return null;

  let background = 0;
  for (let offset = 0; offset < data.length; offset += 4) {
    const gap = distance([data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0]);
    if (gap <= KEY_NEAR) {
      data[offset + 3] = 0;
      background += 1;
    } else if (gap < KEY_FAR) {
      data[offset + 3] = Math.round((255 * (gap - KEY_NEAR)) / (KEY_FAR - KEY_NEAR));
    }
  }
  const share = background / (width * height);
  if (share < MIN_BACKGROUND || share > MAX_BACKGROUND) return null;

  // Deux passes : `trim` s'applique avant le redimensionnement dans un même pipeline.
  const trimmed = await sharp(data, { raw: { width, height, channels: 4 } })
    .trim()
    .png()
    .toBuffer();
  return sharp(trimmed)
    .resize({ height: MAX_HEIGHT, withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

export interface GeminiHeroArtistOptions {
  apiKey: string;
  model?: string | undefined;
  endpoint?: "ai-studio" | "vertex" | undefined;
  fetchImpl?: FetchLike | undefined;
}

const BASE_URLS = {
  "ai-studio": "https://generativelanguage.googleapis.com/v1beta/models",
  vertex: "https://aiplatform.googleapis.com/v1/publishers/google/models",
} as const;

export class GeminiHeroArtist implements HeroArtist {
  static readonly DEFAULT_MODEL = "gemini-2.5-flash-image";

  constructor(private readonly options: GeminiHeroArtistOptions) {}

  async draw(photo: ProductImage): Promise<ProductImage | null> {
    if (photo.mimeType === "image/gif") return null;
    const { apiKey, model, fetchImpl, endpoint = "ai-studio" } = this.options;
    const name = encodeURIComponent(model ?? GeminiHeroArtist.DEFAULT_MODEL);
    const body = await requestJson<{
      candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[];
    }>(
      `${BASE_URLS[endpoint]}/${name}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType: photo.mimeType, data: photo.data.toString("base64") } },
                { text: HERO_PROMPT },
              ],
            },
          ],
        }),
      },
      { service: "Gemini (image)", timeoutMs: 120_000, ...(fetchImpl ? { fetchImpl } : {}) },
    );
    const drawn = (body.candidates?.[0]?.content?.parts ?? []).find(
      (part) => part.inlineData?.data,
    )?.inlineData?.data;
    if (!drawn) return null;
    const data = await cutOut(Buffer.from(drawn, "base64"));
    return data ? { filename: "personnage.png", mimeType: "image/png", data } : null;
  }
}
