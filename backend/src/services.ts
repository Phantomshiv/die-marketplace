import type { AppConfig } from "./config.js";
import { GoogleDriveClient } from "./drive/googleDrive.js";
import { resolveFolders } from "./drive/watcher.js";
import { GoogleAuth } from "./google/auth.js";
import { GeminiHeroArtist } from "./hero/artist.js";
import { GmailMailer } from "./mail/gmail.js";
import type { PipelineDeps, PipelineLogger } from "./pipeline/pipeline.js";
import { createPricingEngine } from "./pricing/engine.js";
import { LlmComparableJudge } from "./pricing/judge.js";
import {
  EbayBrowseSource,
  SerpApiEbaySource,
  EcbExchangeRates,
  OneStopJoeShopSource,
  SerpApiShoppingSource,
  type PriceSource,
} from "./pricing/sources.js";
import { ShopifyClient } from "./shopify/client.js";
import { ShopifyCollections } from "./shopify/collections.js";
import { ShopifyDraftCreator } from "./shopify/draftCreator.js";
import { ShopifyHeroStore } from "./shopify/hero.js";
import { ShopifyProductPublisher } from "./shopify/publisher.js";
import { ValidationService } from "./validation/service.js";
import {
  AnthropicVisionClient,
  GeminiVisionClient,
  OpenAiVisionClient,
  type TextLlm,
  type VisionClient,
} from "./vision/client.js";

function createVision(config: AppConfig): VisionClient & TextLlm {
  if (config.LLM_PROVIDER === "anthropic") {
    return new AnthropicVisionClient({
      apiKey: config.ANTHROPIC_API_KEY ?? "",
      model: config.LLM_MODEL,
    });
  }
  if (config.LLM_PROVIDER === "gemini") {
    return new GeminiVisionClient({
      apiKey: config.GEMINI_API_KEY ?? "",
      model: config.LLM_MODEL,
      endpoint: config.GEMINI_ENDPOINT,
    });
  }
  return new OpenAiVisionClient({
    apiKey: config.OPENAI_API_KEY ?? "",
    model: config.LLM_MODEL,
  });
}

function createPriceSources(config: AppConfig): PriceSource[] {
  const sources: PriceSource[] = [];
  const currency = config.PRICING_CURRENCY;
  const marketplaceId = config.EBAY_MARKETPLACE_ID;
  if (config.SERPAPI_API_KEY) {
    sources.push(
      new SerpApiEbaySource({
        apiKey: config.SERPAPI_API_KEY,
        marketplaceId,
        currency,
      }),
      new SerpApiShoppingSource({ apiKey: config.SERPAPI_API_KEY, currency }),
    );
  }
  if (config.EBAY_CLIENT_ID && config.EBAY_CLIENT_SECRET) {
    sources.push(
      new EbayBrowseSource({
        clientId: config.EBAY_CLIENT_ID,
        clientSecret: config.EBAY_CLIENT_SECRET,
        marketplaceId,
        currency,
      }),
    );
  }
  sources.push(
    new OneStopJoeShopSource({ currency, rates: new EcbExchangeRates() }),
  );
  return sources;
}

export interface Services {
  validation: ValidationService;
  /** Résout les dossiers Drive (créés au besoin) et assemble le pipeline. */
  createPipelineDeps(logger: PipelineLogger): Promise<PipelineDeps>;
}

/** Assemble les services réels à partir de la configuration, sans appel réseau. */
export function createServices(config: AppConfig): Services {
  const auth = new GoogleAuth({
    clientId: config.GOOGLE_CLIENT_ID,
    clientSecret: config.GOOGLE_CLIENT_SECRET,
    refreshToken: config.GOOGLE_REFRESH_TOKEN,
  });
  const shopify = new ShopifyClient({
    storeDomain: config.SHOPIFY_STORE_DOMAIN,
    clientId: config.SHOPIFY_CLIENT_ID,
    clientSecret: config.SHOPIFY_CLIENT_SECRET,
    apiVersion: config.SHOPIFY_API_VERSION,
  });
  const validation = new ValidationService(
    new GmailMailer(auth),
    new ShopifyProductPublisher(shopify, {
      publicationId: config.SHOPIFY_PUBLICATION_ID,
    }),
    {
      jwtSecret: config.JWT_SECRET,
      ttlHours: config.JWT_TTL_HOURS,
      publicBaseUrl: config.PUBLIC_BASE_URL,
      sender: config.GMAIL_SENDER,
      adminEmail: config.ADMIN_EMAIL,
    },
  );

  return {
    validation,
    async createPipelineDeps(logger) {
      const drive = new GoogleDriveClient(auth);
      const folders = await resolveFolders(drive, {
        inboxId: config.DRIVE_INBOX_FOLDER_ID,
        processedId: config.DRIVE_PROCESSED_FOLDER_ID,
        errorsId: config.DRIVE_ERRORS_FOLDER_ID,
      });
      const llm = createVision(config);
      return {
        drive,
        folders,
        vision: llm,
        pricing: createPricingEngine({
          sources: createPriceSources(config),
          judge: new LlmComparableJudge(llm),
          currency: config.PRICING_CURRENCY,
          onSourceError: (source, error) =>
            logger.error(
              `Source de prix « ${source} » indisponible : ${error instanceof Error ? error.message : String(error)}`,
            ),
        }),
        drafts: new ShopifyDraftCreator(shopify, {
          locationId: config.SHOPIFY_LOCATION_ID,
          publicationId: config.SHOPIFY_PUBLICATION_ID,
        }),
        collections: new ShopifyCollections(shopify, {
          publicationId: config.SHOPIFY_PUBLICATION_ID,
        }),
        ...(config.GEMINI_API_KEY && config.HERO_IMAGE_MODEL !== "off"
          ? {
              hero: {
                artist: new GeminiHeroArtist({
                  apiKey: config.GEMINI_API_KEY,
                  model: config.HERO_IMAGE_MODEL,
                  endpoint: config.GEMINI_ENDPOINT,
                }),
                store: new ShopifyHeroStore(shopify),
              },
            }
          : {}),
        logger,
        onDraftCreated: (result, images) =>
          validation.notifyDraft(result, images),
      };
    },
  };
}
