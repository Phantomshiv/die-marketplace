import type { ProductImage } from "../domain.js";
import type { FetchLike } from "../http/retry.js";
import { assertNoUserErrors, type ShopifyGraphql, type UserError } from "./client.js";
import { METAFIELD_NAMESPACE, stageImages } from "./draftCreator.js";

/** Metafield `custom.hero` : le personnage détouré, lu par le bandeau des pièces maîtresses du thème. */
export const HERO_METAFIELD_KEY = "hero";

export interface HeroStore {
  attach(productId: string, hero: ProductImage, alt: string): Promise<void>;
}

const FILE_CREATE = /* GraphQL */ `
  mutation HeroFile($files: [FileCreateInput!]!) {
    fileCreate(files: $files) {
      files {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const METAFIELDS_SET = /* GraphQL */ `
  mutation HeroMetafield($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      userErrors {
        field
        message
      }
    }
  }
`;

export class ShopifyHeroStore implements HeroStore {
  constructor(
    private readonly shopify: ShopifyGraphql,
    private readonly fetchImpl?: FetchLike,
  ) {}

  async attach(productId: string, hero: ProductImage, alt: string): Promise<void> {
    const [originalSource] = await stageImages(this.shopify, [hero], this.fetchImpl);
    const created = await this.shopify.query<{
      fileCreate: { files: { id: string }[] | null; userErrors: UserError[] };
    }>(
      FILE_CREATE,
      { files: [{ originalSource, contentType: "IMAGE", alt }] },
      { idempotent: false },
    );
    assertNoUserErrors("fileCreate", created.fileCreate.userErrors);
    const fileId = created.fileCreate.files?.[0]?.id;
    if (!fileId) throw new Error("Shopify n'a pas renvoyé le fichier du personnage.");

    const set = await this.shopify.query<{ metafieldsSet: { userErrors: UserError[] } }>(
      METAFIELDS_SET,
      {
        metafields: [
          {
            ownerId: productId,
            namespace: METAFIELD_NAMESPACE,
            key: HERO_METAFIELD_KEY,
            type: "file_reference",
            value: fileId,
          },
        ],
      },
    );
    assertNoUserErrors("metafieldsSet", set.metafieldsSet.userErrors);
  }
}
