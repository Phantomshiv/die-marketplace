import type { AppConfig } from "./config.js";
import { GoogleDriveClient } from "./drive/googleDrive.js";
import { resolveFolders } from "./drive/watcher.js";
import { GoogleAuth } from "./google/auth.js";
import type { PipelineDeps, PipelineLogger } from "./pipeline/pipeline.js";
import { createPricingEngine } from "./pricing/engine.js";
import {
  EbayBrowseSource,
  SerpApiEbaySoldSource,
  SerpApiShoppingSource,
  type PriceSource,
} from "./pricing/sources.js";
import { ShopifyClient } from "./shopify/client.js";
import { ShopifyDraftCreator } from "./shopify/draftCreator.js";
import { AnthropicVisionClient, OpenAiVisionClient, type VisionClient } from "./vision/client.js";

function createVision(config: AppConfig): VisionClient {
  if (config.LLM_PROVIDER === "anthropic") {
    return new AnthropicVisionClient({
      apiKey: config.ANTHROPIC_API_KEY ?? "",
      model: config.LLM_MODEL,
    });
  }
  return new OpenAiVisionClient({ apiKey: config.OPENAI_API_KEY ?? "", model: config.LLM_MODEL });
}

function createPriceSources(config: AppConfig): PriceSource[] {
  const sources: PriceSource[] = [];
  const currency = config.PRICING_CURRENCY;
  const marketplaceId = config.EBAY_MARKETPLACE_ID;
  if (config.SERPAPI_API_KEY) {
    sources.push(
      new SerpApiEbaySoldSource({ apiKey: config.SERPAPI_API_KEY, marketplaceId, currency }),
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
  return sources;
}

/** Assemble le pipeline sur les services réels à partir de la configuration. */
export async function createPipelineDeps(
  config: AppConfig,
  logger: PipelineLogger,
): Promise<PipelineDeps> {
  const drive = new GoogleDriveClient(
    new GoogleAuth({
      clientId: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
      refreshToken: config.GOOGLE_REFRESH_TOKEN,
    }),
  );
  const folders = await resolveFolders(drive, {
    inboxId: config.DRIVE_INBOX_FOLDER_ID,
    processedId: config.DRIVE_PROCESSED_FOLDER_ID,
    errorsId: config.DRIVE_ERRORS_FOLDER_ID,
  });
  const shopify = new ShopifyClient({
    storeDomain: config.SHOPIFY_STORE_DOMAIN,
    clientId: config.SHOPIFY_CLIENT_ID,
    clientSecret: config.SHOPIFY_CLIENT_SECRET,
    apiVersion: config.SHOPIFY_API_VERSION,
  });
  return {
    drive,
    folders,
    vision: createVision(config),
    pricing: createPricingEngine({
      sources: createPriceSources(config),
      currency: config.PRICING_CURRENCY,
      onSourceError: (source, error) =>
        logger.error(
          `Source de prix « ${source} » indisponible : ${error instanceof Error ? error.message : String(error)}`,
        ),
    }),
    drafts: new ShopifyDraftCreator(shopify, { locationId: config.SHOPIFY_LOCATION_ID }),
    logger,
  };
}
