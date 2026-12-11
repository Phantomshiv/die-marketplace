import type {
  DraftProduct,
  ListingContent,
  PriceEstimate,
  ProductImage,
  VisionAnalysis,
} from "../domain.js";
import { request, type FetchLike } from "../http/retry.js";
import {
  assertNoUserErrors,
  type ShopifyGraphql,
  type UserError,
} from "./client.js";
import { findOnlineStorePublicationId, PUBLISH } from "./publisher.js";

export interface DraftInput {
  /** Identifiant Drive du dépôt : sert à retrouver le brouillon lors d'un retraitement. */
  sourceId: string;
  listing: ListingContent;
  analysis: VisionAnalysis;
  estimate: PriceEstimate;
  images: ProductImage[];
}

export interface DraftCreator {
  createDraft(input: DraftInput): Promise<DraftProduct>;
}

export const METAFIELD_NAMESPACE = "custom";

/** Metafields `custom.*` lus par le thème (fiche façon inventaire RPG). */
export function buildMetafields(
  analysis: VisionAnalysis,
  estimate: PriceEstimate,
  owner?: string,
): { namespace: string; key: string; type: string; value: string }[] {
  const field = (key: string, type: string, value: string) => ({
    namespace: METAFIELD_NAMESPACE,
    key,
    type,
    value,
  });
  const { accessoires } = analysis;
  return [
    field("condition", "single_line_text_field", analysis.etat),
    field("faction", "single_line_text_field", analysis.categorie),
    ...(owner ? [field("owner", "single_line_text_field", owner)] : []),
    field("rarity_score", "number_integer", String(analysis.score_rarete)),
    field("ai_confidence", "number_integer", String(analysis.score_confiance)),
    field("price_confidence", "single_line_text_field", estimate.confidence),
    field(
      "market_comps",
      "json",
      JSON.stringify({
        currency: estimate.currency,
        low: estimate.low,
        median: estimate.median,
        high: estimate.high,
        suggested_price: estimate.suggestedPrice,
        condition_coefficient: estimate.conditionCoefficient,
        asking_price_discount: estimate.askingPriceDiscount,
        confidence: estimate.confidence,
        reference: estimate.reference ?? null,
        sample_size: estimate.sampleSize,
        rejected_count: estimate.rejectedCount,
        estimated_at: new Date().toISOString().slice(0, 10),
        references: estimate.references.map(
          ({ title, price, url, source, kind, reference }) => ({
            title,
            price,
            url,
            source,
            kind,
            reference: reference ?? false,
          }),
        ),
      }),
    ),
    field(
      "defects",
      "list.single_line_text_field",
      JSON.stringify(analysis.defauts_detectes),
    ),
    field("has_box", "boolean", String(accessoires.boite)),
    field("has_manual", "boolean", String(accessoires.notice)),
    field("is_complete", "boolean", String(accessoires.complet)),
    field("special_edition", "boolean", String(analysis.edition_speciale)),
    ...(analysis.annee_estimee === null
      ? []
      : [field("year", "number_integer", String(analysis.annee_estimee))]),
  ];
}

const FIND_BY_SOURCE = /* GraphQL */ `
  query FindBySource($query: String!) {
    shop {
      currencyCode
    }
    products(first: 5, query: $query) {
      nodes {
        id
        handle
        tags
      }
    }
  }
`;

/** Tag posé sur le produit pour le relier à son dépôt Drive. */
export function sourceTag(sourceId: string): string {
  return `drive-${sourceId}`;
}

const FIRST_LOCATION = /* GraphQL */ `
  query FirstLocation {
    locations(first: 1) {
      nodes {
        id
      }
    }
  }
`;

const STAGED_UPLOADS = /* GraphQL */ `
  mutation StagedUploads($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets {
        url
        resourceUrl
        parameters {
          name
          value
        }
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const PRODUCT_SET = /* GraphQL */ `
  mutation CreateDraft($input: ProductSetInput!) {
    productSet(input: $input, synchronous: true) {
      product {
        id
        handle
      }
      userErrors {
        field
        message
      }
    }
  }
`;

interface StagedTarget {
  url: string;
  resourceUrl: string;
  parameters: { name: string; value: string }[];
}

export interface ShopifyDraftCreatorOptions {
  /** Emplacement de stock ; à défaut, le premier emplacement de la boutique. */
  locationId?: string | undefined;
  /** Publication cible ; à défaut, celle du canal « Boutique en ligne ». */
  publicationId?: string | undefined;
  fetchImpl?: FetchLike | undefined;
}

export function adminProductUrl(
  storeDomain: string,
  productGid: string,
): string {
  const store = storeDomain.replace(/\.myshopify\.com$/i, "");
  return `https://admin.shopify.com/store/${store}/products/${productGid.split("/").pop() ?? ""}`;
}

export class ShopifyDraftCreator implements DraftCreator {
  private locationId: string | undefined;
  private publicationId: string | undefined;

  constructor(
    private readonly shopify: ShopifyGraphql,
    private readonly options: ShopifyDraftCreatorOptions = {},
  ) {
    this.locationId = options.locationId;
    this.publicationId = options.publicationId;
  }

  /**
   * Rattache le produit au canal de vente. Un brouillon reste invisible, mais une fiche passée en
   * « Active » depuis l'admin Shopify apparaît alors sur la boutique sans autre manipulation.
   */
  private async addToSalesChannel(productId: string): Promise<void> {
    this.publicationId ??= await findOnlineStorePublicationId(this.shopify);
    const data = await this.shopify.query<{
      publishablePublish: { userErrors: UserError[] };
    }>(PUBLISH, {
      id: productId,
      input: [{ publicationId: this.publicationId }],
    });
    assertNoUserErrors(
      "publishablePublish",
      data.publishablePublish.userErrors,
    );
  }

  private toDraft(
    product: { id: string; handle: string },
    created: boolean,
  ): DraftProduct {
    return {
      id: product.id,
      handle: product.handle,
      adminUrl: adminProductUrl(this.shopify.storeDomain, product.id),
      created,
    };
  }

  /**
   * Un brouillon déjà créé pour ce dépôt est retrouvé par son tag au lieu d'être dupliqué. Le SKU
   * ne convient pas : une nouvelle analyse peut changer l'état ou l'année, donc le SKU.
   */
  private async findBySource(
    sourceId: string,
  ): Promise<{
    currency: string;
    existing: { id: string; handle: string } | undefined;
  }> {
    const tag = sourceTag(sourceId);
    const data = await this.shopify.query<{
      shop: { currencyCode: string };
      products: { nodes: { id: string; handle: string; tags: string[] }[] };
    }>(FIND_BY_SOURCE, { query: `tag:"${tag}"` });
    return {
      currency: data.shop.currencyCode,
      existing: data.products.nodes.find((product) =>
        product.tags.includes(tag),
      ),
    };
  }

  private async resolveLocationId(): Promise<string> {
    if (!this.locationId) {
      const data = await this.shopify.query<{
        locations: { nodes: { id: string }[] };
      }>(FIRST_LOCATION);
      const id = data.locations.nodes[0]?.id;
      if (!id)
        throw new Error("Aucun emplacement de stock dans la boutique Shopify.");
      this.locationId = id;
    }
    return this.locationId;
  }

  private async uploadImages(images: ProductImage[]): Promise<string[]> {
    const data = await this.shopify.query<{
      stagedUploadsCreate: {
        stagedTargets: StagedTarget[];
        userErrors: UserError[];
      };
    }>(STAGED_UPLOADS, {
      input: images.map((image) => ({
        resource: "IMAGE",
        filename: image.filename,
        mimeType: image.mimeType,
        httpMethod: "POST",
        fileSize: String(image.data.byteLength),
      })),
    });
    assertNoUserErrors(
      "stagedUploadsCreate",
      data.stagedUploadsCreate.userErrors,
    );
    const targets = data.stagedUploadsCreate.stagedTargets;
    if (targets.length !== images.length) {
      throw new Error("Shopify n'a pas renvoyé une cible d'upload par image.");
    }

    const { fetchImpl } = this.options;
    await Promise.all(
      targets.map(async (target, index) => {
        const image = images[index];
        if (!image) return;
        await request(
          target.url,
          {
            method: "POST",
            // Le fichier doit être le dernier champ du formulaire.
            body: (() => {
              const form = new FormData();
              for (const { name, value } of target.parameters)
                form.append(name, value);
              form.append(
                "file",
                new Blob([new Uint8Array(image.data)], {
                  type: image.mimeType,
                }),
                image.filename,
              );
              return form;
            })(),
          },
          { service: "Shopify (upload)", ...(fetchImpl ? { fetchImpl } : {}) },
        );
      }),
    );
    return targets.map((target) => target.resourceUrl);
  }

  async createDraft(input: DraftInput): Promise<DraftProduct> {
    const { sourceId, listing, analysis, estimate, images } = input;
    const { currency, existing } = await this.findBySource(sourceId);
    if (existing) return this.toDraft(existing, false);
    // Shopify lit le prix dans la devise de la boutique, sans conversion.
    if (currency !== estimate.currency) {
      throw new Error(
        `La boutique Shopify est en ${currency} mais les prix sont estimés en ${estimate.currency} (PRICING_CURRENCY).`,
      );
    }

    const [locationId, sources] = await Promise.all([
      this.resolveLocationId(),
      this.uploadImages(images),
    ]);

    const data = await this.shopify.query<{
      productSet: {
        product: { id: string; handle: string } | null;
        userErrors: UserError[];
      };
    }>(
      PRODUCT_SET,
      {
        input: {
          title: listing.title,
          descriptionHtml: listing.descriptionHtml,
          status: "DRAFT",
          vendor: listing.vendor,
          productType: listing.productType,
          tags: [...listing.tags, sourceTag(sourceId)],
          metafields: buildMetafields(analysis, estimate, listing.owner),
          files: sources.map((originalSource, index) => ({
            originalSource,
            contentType: "IMAGE",
            alt:
              index === 0
                ? listing.title
                : `${listing.title} (photo ${index + 1})`,
          })),
          productOptions: [
            { name: "Title", values: [{ name: "Default Title" }] },
          ],
          variants: [
            {
              optionValues: [{ optionName: "Title", name: "Default Title" }],
              // Sans prix fiable : 0, que la publication refuse tant qu'il n'a pas été saisi.
              price: (estimate.suggestedPrice ?? 0).toFixed(2),
              sku: listing.sku,
              // Pièce unique : stock suivi, une seule unité, pas de survente.
              inventoryPolicy: "DENY",
              inventoryItem: { tracked: true },
              inventoryQuantities: [
                { locationId, name: "available", quantity: 1 },
              ],
            },
          ],
        },
      },
      { idempotent: false },
    );
    assertNoUserErrors("productSet", data.productSet.userErrors);
    if (!data.productSet.product)
      throw new Error("Shopify n'a pas renvoyé le produit créé.");
    const draft = this.toDraft(data.productSet.product, true);
    // Sans prix, pas de canal : une fiche activée depuis l'admin serait en vente à 0.
    if (estimate.suggestedPrice === null) {
      draft.warning =
        "Fiche sans prix, non rattachée au canal Boutique en ligne. Après avoir saisi le prix, publiez avec le bouton de l'e-mail ; activée depuis l'admin, cochez le canal à la main.";
      return draft;
    }
    try {
      await this.addToSalesChannel(draft.id);
    } catch (cause) {
      // Le brouillon existe : échouer ici le laisserait sans e-mail de validation.
      draft.warning =
        `Brouillon non rattaché au canal Boutique en ligne (${cause instanceof Error ? cause.message : String(cause)}). ` +
        "Le bouton Publier de l'e-mail le fera ; activé depuis l'admin, cochez le canal à la main.";
    }
    return draft;
  }
}
