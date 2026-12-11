import { CATEGORIES, type Category } from "../domain.js";
import {
  assertNoUserErrors,
  type ShopifyGraphql,
  type UserError,
} from "./client.js";
import { findOnlineStorePublicationId, PUBLISH } from "./publisher.js";

/** Collection automatique Shopify : regroupe les produits portant `tag`. */
export interface CollectionSpec {
  title: string;
  tag: string;
  /** Modèle de thème `collection.<suffixe>.json` utilisé pour l'afficher. */
  templateSuffix?: string;
}

export interface CollectionManager {
  /** Crée la collection si elle n'existe pas encore ; sans effet sinon. */
  ensure(spec: CollectionSpec): Promise<void>;
}

/** Préfixe du tag qui rattache une figurine à la collection de son propriétaire. */
export const OWNER_TAG_PREFIX = "Collectionneur: ";
export const OWNER_TEMPLATE_SUFFIX = "collectionneur";

export function ownerTag(owner: string): string {
  return `${OWNER_TAG_PREFIX}${owner}`;
}

/** Vitrine d'un propriétaire : toutes ses figurines, avec la vue d'ensemble du thème. */
export function ownerCollection(owner: string): CollectionSpec {
  return {
    title: `Collection de ${owner}`,
    tag: ownerTag(owner),
    templateSuffix: OWNER_TEMPLATE_SUFFIX,
  };
}

/** Rayon d'une faction ; « Autre » n'a pas de rayon. */
export function factionCollection(
  faction: Category,
): CollectionSpec | undefined {
  return faction === "Autre" ? undefined : { title: faction, tag: faction };
}

export function allFactionCollections(): CollectionSpec[] {
  return CATEGORIES.flatMap((faction) => factionCollection(faction) ?? []);
}

const FIND = /* GraphQL */ `
  query FindCollection($query: String!) {
    collections(first: 25, query: $query) {
      nodes {
        id
        title
      }
    }
  }
`;

const CREATE = /* GraphQL */ `
  mutation CreateCollection($input: CollectionInput!) {
    collectionCreate(input: $input) {
      collection {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

export interface ShopifyCollectionsOptions {
  /** Publication cible ; à défaut, celle du canal « Boutique en ligne ». */
  publicationId?: string | undefined;
}

export class ShopifyCollections implements CollectionManager {
  private readonly known = new Set<string>();
  private publicationId: string | undefined;

  constructor(
    private readonly shopify: ShopifyGraphql,
    options: ShopifyCollectionsOptions = {},
  ) {
    this.publicationId = options.publicationId;
  }

  async ensure(spec: CollectionSpec): Promise<void> {
    if (this.known.has(spec.title)) return;
    const found = await this.shopify.query<{
      collections: { nodes: { id: string; title: string }[] };
    }>(FIND, { query: `title:"${spec.title.replace(/["\\]/g, " ")}"` });
    // La recherche Shopify est approximative : seul un titre identique compte.
    if (!found.collections.nodes.some((node) => node.title === spec.title)) {
      const created = await this.shopify.query<{
        collectionCreate: {
          collection: { id: string } | null;
          userErrors: UserError[];
        };
      }>(
        CREATE,
        {
          input: {
            title: spec.title,
            ...(spec.templateSuffix
              ? { templateSuffix: spec.templateSuffix }
              : {}),
            ruleSet: {
              appliedDisjunctively: false,
              rules: [
                { column: "TAG", relation: "EQUALS", condition: spec.tag },
              ],
            },
          },
        },
        { idempotent: false },
      );
      assertNoUserErrors(
        "collectionCreate",
        created.collectionCreate.userErrors,
      );
      const id = created.collectionCreate.collection?.id;
      if (!id) throw new Error("Shopify n'a pas renvoyé la collection créée.");

      this.publicationId ??= await findOnlineStorePublicationId(this.shopify);
      const published = await this.shopify.query<{
        publishablePublish: { userErrors: UserError[] };
      }>(PUBLISH, { id, input: [{ publicationId: this.publicationId }] });
      assertNoUserErrors(
        "publishablePublish",
        published.publishablePublish.userErrors,
      );
    }
    this.known.add(spec.title);
  }
}
