import type { Comparable } from "../domain.js";
import { requestJson, type FetchLike } from "../http/retry.js";

export interface PriceSource {
  readonly name: string;
  search(query: string): Promise<Comparable[]>;
}

function isValidComparable(c: Comparable): boolean {
  return (
    Number.isFinite(c.price) &&
    c.price > 0 &&
    /^https?:\/\//.test(c.url) &&
    c.title !== ""
  );
}

const EBAY_SITES: Record<string, { domain: string; currency: string }> = {
  EBAY_FR: { domain: "ebay.fr", currency: "EUR" },
  EBAY_DE: { domain: "ebay.de", currency: "EUR" },
  EBAY_IT: { domain: "ebay.it", currency: "EUR" },
  EBAY_ES: { domain: "ebay.es", currency: "EUR" },
  EBAY_GB: { domain: "ebay.co.uk", currency: "GBP" },
  EBAY_US: { domain: "ebay.com", currency: "USD" },
};

/** Les prix ne sont pas convertis : une source dans une autre devise fausserait l'estimation. */
function assertCurrency(
  source: string,
  sourceCurrency: string,
  currency: string,
): void {
  if (sourceCurrency !== currency) {
    throw new Error(
      `${source} renvoie des prix en ${sourceCurrency}, incompatibles avec PRICING_CURRENCY=${currency}.`,
    );
  }
}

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

/**
 * Annonces eBay en cours, via SerpApi. SerpApi a retiré le filtre des ventes terminées
 * (`show_only=Sold` répond 400) : ces prix sont des prix demandés, pas des ventes conclues.
 */
export class SerpApiEbaySource implements PriceSource {
  readonly name = "eBay (annonces en cours, SerpApi)";

  constructor(private readonly options: SerpApiOptions) {}

  async search(query: string): Promise<Comparable[]> {
    const { apiKey, marketplaceId, currency, fetchImpl } = this.options;
    const site = EBAY_SITES[marketplaceId];
    if (!site)
      throw new Error(
        `EBAY_MARKETPLACE_ID non pris en charge : ${marketplaceId}.`,
      );
    assertCurrency(this.name, site.currency, currency);
    const params = new URLSearchParams({
      engine: "ebay",
      ebay_domain: site.domain,
      _nkw: query,
      api_key: apiKey,
    });
    const body = await requestJson<{
      organic_results?: {
        title?: string;
        link?: string;
        price?: SerpApiPrice;
        buying_format?: string;
      }[];
    }>(
      `https://serpapi.com/search.json?${params}`,
      {},
      { service: "SerpApi", ...(fetchImpl ? { fetchImpl } : {}) },
    );
    return (
      (body.organic_results ?? [])
        // Une enchère en cours affiche la dernière mise, pas un prix de vente.
        .filter((result) => result.buying_format !== "auction")
        .map((result) => ({
          title: result.title ?? "",
          price:
            result.price?.extracted ??
            result.price?.from?.extracted ??
            Number.NaN,
          currency,
          url: result.link ?? "",
          source: "eBay",
          kind: "active" as const,
        }))
        .filter(isValidComparable)
    );
  }
}

export interface ExchangeRates {
  /** Nombre d'unités de `to` pour une unité de `from`. */
  rate(from: string, to: string): Promise<number>;
}

/** Cours de référence de la BCE (frankfurter.dev), gardés en mémoire pour la journée. */
export class EcbExchangeRates implements ExchangeRates {
  private readonly cache = new Map<string, { value: number; day: string }>();

  constructor(
    private readonly options: {
      fetchImpl?: FetchLike | undefined;
      now?: () => Date;
    } = {},
  ) {}

  async rate(from: string, to: string): Promise<number> {
    if (from === to) return 1;
    const day = (this.options.now?.() ?? new Date()).toISOString().slice(0, 10);
    const key = `${from}>${to}`;
    const cached = this.cache.get(key);
    if (cached?.day === day) return cached.value;
    const { fetchImpl } = this.options;
    const body = await requestJson<{ rates?: Record<string, number> }>(
      `https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`,
      {},
      { service: "Cours de change", ...(fetchImpl ? { fetchImpl } : {}) },
    );
    const value = body.rates?.[to];
    if (value === undefined || !Number.isFinite(value) || value <= 0) {
      throw new Error(`Cours de change ${from} vers ${to} indisponible.`);
    }
    this.cache.set(key, { value, day });
    return value;
  }
}

export interface OneStopJoeShopOptions {
  currency: string;
  rates: ExchangeRates;
  fetchImpl?: FetchLike | undefined;
}

/**
 * Prix de onestopjoeshop.com, marchand spécialisé dont Nizar a validé les prix : comparables de référence.
 * Lecture de la recherche publique de sa boutique Shopify, limitée à ses rayons « Figure » et « Vehicle »
 * (qui range aussi les playsets ; les pièces détachées sont en « Surplus »), en stock ou déjà vendus.
 * Prix en dollars, convertis au cours du jour.
 */
export class OneStopJoeShopSource implements PriceSource {
  readonly name = "onestopjoeshop.com";

  constructor(private readonly options: OneStopJoeShopOptions) {}

  async search(query: string): Promise<Comparable[]> {
    const { currency, rates, fetchImpl } = this.options;
    const params = new URLSearchParams({
      q: query,
      "resources[type]": "product",
      "resources[limit]": "10",
      "resources[options][unavailable_products]": "show",
      "resources[options][fields]": "title",
    });
    const body = await requestJson<{
      resources?: {
        results?: {
          products?: {
            title?: string;
            price?: string;
            url?: string;
            type?: string;
            available?: boolean;
          }[];
        };
      };
    }>(
      `https://onestopjoeshop.com/search/suggest.json?${params}`,
      { headers: { accept: "application/json" } },
      { service: "onestopjoeshop.com", ...(fetchImpl ? { fetchImpl } : {}) },
    );
    const figures = (body.resources?.results?.products ?? []).filter(
      (product) => product.type === "Figure" || product.type === "Vehicle",
    );
    if (figures.length === 0) return [];
    const rate = await rates.rate("USD", currency);
    return figures
      .map((product) => ({
        title: product.title ?? "",
        price: Math.round(Number(product.price) * rate * 100) / 100,
        currency,
        url: `https://onestopjoeshop.com${(product.url ?? "").split("?")[0]}`,
        source: "onestopjoeshop.com",
        // Une pièce épuisée s'est vendue à ce prix.
        kind:
          product.available === false ? ("sold" as const) : ("active" as const),
        reference: true,
        referenceKind:
          product.type === "Vehicle"
            ? ("VEHICULE" as const)
            : ("FIGURINE" as const),
      }))
      .filter(isValidComparable);
  }
}

const ACTIVE_MARKETPLACES = /etsy|leboncoin|ebay|rakuten|vinted/i;

/** Annonces actives Etsy, Leboncoin et autres places de marché, via Google Shopping (SerpApi). */
export class SerpApiShoppingSource implements PriceSource {
  readonly name = "Annonces actives (Etsy, Leboncoin)";

  constructor(
    private readonly options: Omit<SerpApiOptions, "marketplaceId">,
  ) {}

  async search(query: string): Promise<Comparable[]> {
    const { apiKey, currency, fetchImpl } = this.options;
    // La recherche est faite sur Google Shopping France (`gl=fr`), donc en euros.
    assertCurrency(this.name, "EUR", currency);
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
    if (this.token && this.token.expiresAt - 60_000 > now)
      return this.token.value;
    const { clientId, clientSecret } = this.options;
    const body = await requestJson<{
      access_token: string;
      expires_in: number;
    }>(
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
    this.token = {
      value: body.access_token,
      expiresAt: now + body.expires_in * 1000,
    };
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
      .filter(
        (item) => !item.price?.currency || item.price.currency === currency,
      )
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
