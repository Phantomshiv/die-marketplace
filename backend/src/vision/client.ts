import type { ProductImage, VisionAnalysis } from "../domain.js";
import { requestJson, type FetchLike } from "../http/retry.js";
import {
  parseVisionResponse,
  VISION_SYSTEM_PROMPT,
  VISION_USER_PROMPT,
  VisionParseError,
} from "./prompt.js";

export interface VisionClient {
  analyze(images: ProductImage[]): Promise<VisionAnalysis>;
}

export interface LlmVisionOptions {
  apiKey: string;
  model?: string | undefined;
  fetchImpl?: FetchLike | undefined;
}

const LLM_TIMEOUT_MS = 120_000;

/** Base commune : une réponse mal formée est redemandée une fois avant d'échouer. */
abstract class LlmVisionClient implements VisionClient {
  protected abstract complete(images: ProductImage[]): Promise<string>;

  async analyze(images: ProductImage[]): Promise<VisionAnalysis> {
    try {
      return parseVisionResponse(await this.complete(images));
    } catch (error) {
      if (!(error instanceof VisionParseError)) throw error;
      return parseVisionResponse(await this.complete(images));
    }
  }
}

export class OpenAiVisionClient extends LlmVisionClient {
  static readonly DEFAULT_MODEL = "gpt-4o";

  constructor(private readonly options: LlmVisionOptions) {
    super();
  }

  protected async complete(images: ProductImage[]): Promise<string> {
    const { apiKey, model, fetchImpl } = this.options;
    const body = await requestJson<{ choices?: { message?: { content?: string | null } }[] }>(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: model ?? OpenAiVisionClient.DEFAULT_MODEL,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: VISION_SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: VISION_USER_PROMPT },
                ...images.map((image) => ({
                  type: "image_url",
                  image_url: {
                    url: `data:${image.mimeType};base64,${image.data.toString("base64")}`,
                  },
                })),
              ],
            },
          ],
        }),
      },
      { service: "OpenAI", timeoutMs: LLM_TIMEOUT_MS, ...(fetchImpl ? { fetchImpl } : {}) },
    );
    return body.choices?.[0]?.message?.content ?? "";
  }
}

export class AnthropicVisionClient extends LlmVisionClient {
  static readonly DEFAULT_MODEL = "claude-sonnet-4-5";

  constructor(private readonly options: LlmVisionOptions) {
    super();
  }

  protected async complete(images: ProductImage[]): Promise<string> {
    const { apiKey, model, fetchImpl } = this.options;
    const body = await requestJson<{ content?: { type: string; text?: string }[] }>(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: model ?? AnthropicVisionClient.DEFAULT_MODEL,
          max_tokens: 2000,
          system: VISION_SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: [
                ...images.map((image) => ({
                  type: "image",
                  source: {
                    type: "base64",
                    media_type: image.mimeType,
                    data: image.data.toString("base64"),
                  },
                })),
                { type: "text", text: VISION_USER_PROMPT },
              ],
            },
          ],
        }),
      },
      { service: "Anthropic", timeoutMs: LLM_TIMEOUT_MS, ...(fetchImpl ? { fetchImpl } : {}) },
    );
    return (body.content ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("");
  }
}

export interface GeminiVisionOptions extends LlmVisionOptions {
  /** `ai-studio` : clé Google AI Studio. `vertex` : clé Vertex AI (mode express). */
  endpoint?: "ai-studio" | "vertex" | undefined;
}

const GEMINI_BASE_URLS = {
  "ai-studio": "https://generativelanguage.googleapis.com/v1beta/models",
  vertex: "https://aiplatform.googleapis.com/v1/publishers/google/models",
} as const;

export class GeminiVisionClient extends LlmVisionClient {
  static readonly DEFAULT_MODEL = "gemini-3.5-flash";

  constructor(private readonly options: GeminiVisionOptions) {
    super();
  }

  protected async complete(images: ProductImage[]): Promise<string> {
    const { apiKey, model, fetchImpl, endpoint = "ai-studio" } = this.options;
    const name = encodeURIComponent(model ?? GeminiVisionClient.DEFAULT_MODEL);
    // Gemini n'accepte pas les GIF : l'analyse se fait sur les autres photos du dépôt.
    const supported = images.filter((image) => image.mimeType !== "image/gif");
    if (supported.length === 0) {
      throw new Error(
        "Gemini n'analyse pas les GIF : déposez une photo JPEG, PNG ou WebP.",
      );
    }
    const body = await requestJson<{
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    }>(
      `${GEMINI_BASE_URLS[endpoint]}/${name}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: VISION_SYSTEM_PROMPT }] },
          contents: [
            {
              role: "user",
              parts: [
                ...supported.map((image) => ({
                  inlineData: {
                    mimeType: image.mimeType,
                    data: image.data.toString("base64"),
                  },
                })),
                { text: VISION_USER_PROMPT },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json" },
        }),
      },
      {
        service: "Gemini",
        timeoutMs: LLM_TIMEOUT_MS,
        ...(fetchImpl ? { fetchImpl } : {}),
      },
    );
    return (body.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("");
  }
}
