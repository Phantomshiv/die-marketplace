import {
  assertNoUserErrors,
  type ShopifyGraphql,
  type UserError,
} from "./client.js";
import { adminProductUrl } from "./draftCreator.js";

export type ProductStatus = "DRAFT" | "ACTIVE" | "ARCHIVED" | "UNLISTED";

export interface ProductSummary {
  id: string;
  title: string;
  status: ProductStatus;
  adminUrl: string;
  /** Adresse publique de la fiche, connue une fois le produit en ligne. */
  storefrontUrl: string | undefined;
  /** Prix de vente actuel ; 0 pour une fiche créée sans prix fiable. */
  price: number;
  /** Prix suggéré à la création de la fiche ; absent si aucun n'a été proposé. */
  suggestedPrice?: number;
}

export interface ProductPublisher {
  /** `undefined` si le produit n'existe plus. */
  find(productId: string): Promise<ProductSummary | undefined>;
  /** Publie sur la boutique en ligne puis passe le produit en `ACTIVE`. */
  publish(productId: string): Promise<ProductSummary>;
  /** Passe le brouillon en `ARCHIVED`. */
  archive(productId: string): Promise<ProductSummary>;
}

const PRODUCT_FIELDS = /* GraphQL */ `
  id
  title
  status
  onlineStoreUrl
  priceRangeV2 {
    maxVariantPrice {
      amount
    }
  }
  marketComps: metafield(namespace: "custom", key: "market_comps") {
    value
  }
`;

const FIND_PRODUCT = /* GraphQL */ `
  query FindProduct($id: ID!) {
    product(id: $id) {
      ${PRODUCT_FIELDS}
    }
  }
`;

const PUBLICATIONS = /* GraphQL */ `
  query Publications {
    publications(first: 50) {
      nodes {
        id
        catalog {
          title
        }
      }
    }
  }
`;

export const PUBLISH = /* GraphQL */ `
  mutation Publish($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) {
      userErrors {
        field
        message
      }
    }
  }
`;

const SET_STATUS = /* GraphQL */ `
  mutation SetStatus($product: ProductUpdateInput!) {
    productUpdate(product: $product) {
      product {
        ${PRODUCT_FIELDS}
      }
      userErrors {
        field
        message
      }
    }
  }
`;

interface ProductNode {
  id: string;
  title: string;
  status: ProductStatus;
  onlineStoreUrl: string | null;
  priceRangeV2: { maxVariantPrice: { amount: string } } | null;
  marketComps?: { value: string } | null;
}

function suggestedPrice(node: ProductNode): number | undefined {
  try {
    const value = (
      JSON.parse(node.marketComps?.value ?? "{}") as {
        suggested_price?: unknown;
      }
    ).suggested_price;
    return typeof value === "number" && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

export interface ShopifyPublisherOptions {
  /** Publication cible ; à défaut, celle du canal « Boutique en ligne ». */
  publicationId?: string | undefined;
}

const ONLINE_STORE = /online store|boutique en ligne/i;

export async function findOnlineStorePublicationId(
  shopify: ShopifyGraphql,
): Promise<string> {
  const data = await shopify.query<{
    publications: {
      nodes: { id: string; catalog: { title: string } | null }[];
    };
  }>(PUBLICATIONS);
  const match = data.publications.nodes.find((node) =>
    ONLINE_STORE.test(node.catalog?.title ?? ""),
  );
  if (!match) {
    throw new Error(
      "Canal « Boutique en ligne » introuvable : renseignez SHOPIFY_PUBLICATION_ID.",
    );
  }
  return match.id;
}

export class ShopifyProductPublisher implements ProductPublisher {
  private publicationId: string | undefined;

  constructor(
    private readonly shopify: ShopifyGraphql,
    options: ShopifyPublisherOptions = {},
  ) {
    this.publicationId = options.publicationId;
  }

  private toSummary(node: ProductNode): ProductSummary {
    const suggested = suggestedPrice(node);
    return {
      id: node.id,
      title: node.title,
      status: node.status,
      adminUrl: adminProductUrl(this.shopify.storeDomain, node.id),
      storefrontUrl: node.onlineStoreUrl ?? undefined,
      price: Number(node.priceRangeV2?.maxVariantPrice.amount ?? 0),
      ...(suggested === undefined ? {} : { suggestedPrice: suggested }),
    };
  }

  async find(productId: string): Promise<ProductSummary | undefined> {
    const data = await this.shopify.query<{ product: ProductNode | null }>(
      FIND_PRODUCT,
      {
        id: productId,
      },
    );
    return data.product ? this.toSummary(data.product) : undefined;
  }

  private async resolvePublicationId(): Promise<string> {
    this.publicationId ??= await findOnlineStorePublicationId(this.shopify);
    return this.publicationId;
  }

  private async setStatus(
    productId: string,
    status: ProductStatus,
  ): Promise<ProductSummary> {
    const data = await this.shopify.query<{
      productUpdate: { product: ProductNode | null; userErrors: UserError[] };
    }>(SET_STATUS, { product: { id: productId, status } });
    assertNoUserErrors("productUpdate", data.productUpdate.userErrors);
    if (!data.productUpdate.product)
      throw new Error("Shopify n'a pas renvoyé le produit.");
    return this.toSummary(data.productUpdate.product);
  }

  async publish(productId: string): Promise<ProductSummary> {
    // Canal d'abord : un brouillon publié sur un canal reste invisible tant qu'il n'est pas ACTIVE.
    const publicationId = await this.resolvePublicationId();
    const data = await this.shopify.query<{
      publishablePublish: { userErrors: UserError[] };
    }>(PUBLISH, { id: productId, input: [{ publicationId }] });
    assertNoUserErrors(
      "publishablePublish",
      data.publishablePublish.userErrors,
    );
    return this.setStatus(productId, "ACTIVE");
  }

  archive(productId: string): Promise<ProductSummary> {
    return this.setStatus(productId, "ARCHIVED");
  }
}
