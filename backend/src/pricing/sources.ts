import type { Comparable } from "../domain.js";
import { requestJson, type FetchLike } from "../http/retry.js";

export interface PriceSource {
  readonly name: string;
  search(query: string): Promise<Comparable[]>;
}

function isValidComparable(c: Comparable): boolean {
  return Number.isFinite(c.price) && c.price > 0 && /^https?:\/\//.test(c.url) && c.title !== "";
}

const EBAY_DOMAINS: Record<string, string> = {
  EBAY_FR: "ebay.fr",
  EBAY_DE: "ebay.de",
  EBAY_GB: "ebay.co.uk",
  EBAY_IT: "ebay.it",
  EBAY_ES: "ebay.es",
  EBAY_US: "ebay.com",
};

export interface SerpApiOptions {
  apiKey: string;
  marketplaceId: string;
  currency: string;
  fetchImpl?: FetchLike | undefined;
}

interface SerpApiPrice {
  extracted?: number;
  from?: { extracted?: number };
}

/** Ventes eBay terminées et vendues, via SerpApi (l'API Browse officielle ne les expose pas). */
export class SerpApiEbaySoldSource implements PriceSource {
  readonly name = "eBay (ventes réussies)";

  constructor(private readonly options: SerpApiOptions) {}

  async search(query: string): Promise<Comparable[]> {
    const { apiKey, marketplaceId, currency, fetchImpl } = this.options;
    const params = new URLSearchParams({
      engine: "ebay",
      ebay_domain: EBAY_DOMAINS[marketplaceId] ?? "ebay.fr",
      _nkw: query,
      LH_Sold: "1",
      LH_Complete: "1",
      api_key: apiKey,
    });
    const body = await requestJson<{
      organic_results?: { title?: string; link?: string; price?: SerpApiPrice }[];
    }>(
      `https://serpapi.com/search.json?${params}`,
      {},
      { service: "SerpApi", ...(fetchImpl ? { fetchImpl } : {}) },
    );
    return (body.organic_results ?? [])
      .map((result) => ({
        title: result.title ?? "",
        price: result.price?.extracted ?? result.price?.from?.extracted ?? Number.NaN,
        currency,
        url: result.link ?? "",
        source: "eBay",
        kind: "sold" as const,
      }))
      .filter(isValidComparable);
  }
}

const ACTIVE_MARKETPLACES = /etsy|leboncoin|ebay|rakuten|vinted/i;

/** Annonces actives Etsy, Leboncoin et autres places de marché, via Google Shopping (SerpApi). */
export class SerpApiShoppingSource implements PriceSource {
  readonly name = "Annonces actives (Etsy, Leboncoin)";

  constructor(private readonly options: Omit<SerpApiOptions, "marketplaceId">) {}

  async search(query: string): Promise<Comparable[]> {
    const { apiKey, currency, fetchImpl } = this.options;
    const params = new URLSearchParams({
      engine: "google_shopping",
      q: `${query} occasion`,
      gl: "fr",
      hl: "fr",
      api_key: apiKey,
    });
    const body = await requestJson<{
      shopping_results?: {
        title?: string;
        link?: string;
        product_link?: string;
        source?: string;
        extracted_price?: number;
      }[];
    }>(
      `https://serpapi.com/search.json?${params}`,
      {},
      { service: "SerpApi", ...(fetchImpl ? { fetchImpl } : {}) },
    );
    return (body.shopping_results ?? [])
      .filter((result) => ACTIVE_MARKETPLACES.test(result.source ?? ""))
      .map((result) => ({
        title: result.title ?? "",
        price: result.extracted_price ?? Number.NaN,
        currency,
        url: result.link ?? result.product_link ?? "",
        source: result.source ?? "Marketplace",
        kind: "active" as const,
      }))
      .filter(isValidComparable);
  }
}

export interface EbayBrowseOptions {
  clientId: string;
  clientSecret: string;
  marketplaceId: string;
  currency: string;
  fetchImpl?: FetchLike | undefined;
  now?: () => number;
}

/** Annonces eBay actives, via l'API Browse officielle (jeton d'application). */
export class EbayBrowseSource implements PriceSource {
  readonly name = "eBay (annonces actives)";
  private token: { value: string; expiresAt: number } | undefined;

  constructor(private readonly options: EbayBrowseOptions) {}

  private get requestOptions() {
    const { fetchImpl } = this.options;
    return { service: "eBay", ...(fetchImpl ? { fetchImpl } : {}) };
  }

  private async accessToken(): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    if (this.token && this.token.expiresAt - 60_000 > now) return this.token.value;
    const { clientId, clientSecret } = this.options;
    const body = await requestJson<{ access_token: string; expires_in: number }>(
      "https://api.ebay.com/identity/v1/oauth2/token",
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          scope: "https://api.ebay.com/oauth/api_scope",
        }),
      },
      this.requestOptions,
    );
    this.token = { value: body.access_token, expiresAt: now + body.expires_in * 1000 };
    return body.access_token;
  }

  async search(query: string): Promise<Comparable[]> {
    const { marketplaceId, currency } = this.options;
    const params = new URLSearchParams({ q: query, limit: "50" });
    const body = await requestJson<{
      itemSummaries?: {
        title?: string;
        itemWebUrl?: string;
        price?: { value?: string; currency?: string };
      }[];
    }>(
      `https://api.ebay.com/buy/browse/v1/item_summary/search?${params}`,
      {
        headers: {
          Authorization: `Bearer ${await this.accessToken()}`,
          "X-EBAY-C-MARKETPLACE-ID": marketplaceId,
        },
      },
      this.requestOptions,
    );
    return (body.itemSummaries ?? [])
      .filter((item) => !item.price?.currency || item.price.currency === currency)
      .map((item) => ({
        title: item.title ?? "",
        price: Number(item.price?.value),
        currency,
        url: item.itemWebUrl ?? "",
        source: "eBay",
        kind: "active" as const,
      }))
      .filter(isValidComparable);
  }
}
