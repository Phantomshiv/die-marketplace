import { describe, expect, it, vi } from "vitest";
import { buildListing } from "../src/listing/listing.js";
import { computeEstimate } from "../src/pricing/engine.js";
import { ShopifyClient, ShopifyGraphqlError } from "../src/shopify/client.js";
import {
  allFactionCollections,
  factionCollection,
  ownerCollection,
  ShopifyCollections,
} from "../src/shopify/collections.js";
import { buildMetafields, ShopifyDraftCreator } from "../src/shopify/draftCreator.js";
import { ShopifyHeroStore } from "../src/shopify/hero.js";
import { ShopifyProductPublisher } from "../src/shopify/publisher.js";
import { SAMPLE_ANALYSIS, sampleComparables } from "../src/testing/fakes.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const estimate = computeEstimate(
  sampleComparables().slice(0, 6),
  "NEAR_MINT",
  "EUR",
);
const listing = buildListing(
  SAMPLE_ANALYSIS,
  estimate,
  "JOE-1985-SNKEYESV2-NM-0A42",
);
const image = {
  filename: "face.png",
  mimeType: "image/png",
  data: Buffer.from("png"),
};

/** Faux serveur Shopify : répond selon le nom de l'opération GraphQL. */
function fakeShopify(overrides: Record<string, unknown> = {}) {
  const operations: { name: string; variables: Record<string, unknown> }[] = [];
  const uploads: string[] = [];
  const responses: Record<string, unknown> = {
    FindBySource: { shop: { currencyCode: "EUR" }, products: { nodes: [] } },
    FirstLocation: {
      locations: { nodes: [{ id: "gid://shopify/Location/1" }] },
    },
    StagedUploads: {
      stagedUploadsCreate: {
        stagedTargets: [
          {
            url: "https://upload.test/bucket",
            resourceUrl: "https://upload.test/bucket/face.png",
            parameters: [{ name: "key", value: "tmp/face.png" }],
          },
        ],
        userErrors: [],
      },
    },
    CreateDraft: {
      productSet: {
        product: { id: "gid://shopify/Product/42", handle: "pokemon-rouge" },
        userErrors: [],
      },
    },
    Publications: {
      publications: {
        nodes: [
          {
            id: "gid://shopify/Publication/1",
            catalog: { title: "Online Store" },
          },
        ],
      },
    },
    Publish: { publishablePublish: { userErrors: [] } },
    ...overrides,
  };
  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/admin/oauth/access_token")) {
      return json({ access_token: "jeton-de-test", expires_in: 86399 });
    }
    if (url.startsWith("https://upload.test/")) {
      uploads.push(url);
      return new Response(null, { status: 201 });
    }
    const { query, variables } = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    const name = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
    operations.push({ name, variables });
    return json({ data: responses[name] });
  });
  const client = new ShopifyClient({
    storeDomain: "boutique-test.myshopify.com",
    clientId: "id",
    clientSecret: "secret",
    apiVersion: "2026-10",
    fetchImpl,
    sleep: async () => undefined,
  });
  return { client, fetchImpl, operations, uploads };
}

describe("ShopifyClient", () => {
  it("obtient un jeton par client credentials et le réutilise", async () => {
    const { client, fetchImpl } = fakeShopify();
    await client.query(
      "query FirstLocation { locations(first: 1) { nodes { id } } }",
    );
    await client.query(
      "query FirstLocation { locations(first: 1) { nodes { id } } }",
    );

    const tokenCalls = fetchImpl.mock.calls.filter(([url]) =>
      String(url).includes("oauth"),
    );
    expect(tokenCalls).toHaveLength(1);
    const headers = fetchImpl.mock.calls[1]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(headers["X-Shopify-Access-Token"]).toBe("jeton-de-test");
  });

  it("réessaie quand Shopify répond THROTTLED", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ access_token: "t", expires_in: 86399 }))
      .mockResolvedValueOnce(
        json({
          errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }],
        }),
      )
      .mockResolvedValueOnce(json({ data: { ok: true } }));
    const client = new ShopifyClient({
      storeDomain: "boutique-test.myshopify.com",
      clientId: "id",
      clientSecret: "secret",
      apiVersion: "2026-10",
      fetchImpl,
      sleep: async () => undefined,
    });
    await expect(client.query("query Q { ok }")).resolves.toEqual({ ok: true });
  });

  it("remonte les erreurs GraphQL", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ access_token: "t", expires_in: 86399 }))
      .mockResolvedValueOnce(json({ errors: [{ message: "Champ inconnu" }] }));
    const client = new ShopifyClient({
      storeDomain: "boutique-test.myshopify.com",
      clientId: "id",
      clientSecret: "secret",
      apiVersion: "2026-10",
      fetchImpl,
    });
    await expect(client.query("query Q { ok }")).rejects.toThrow(
      ShopifyGraphqlError,
    );
  });
});

describe("ShopifyDraftCreator", () => {
  const input = {
    sourceId: "drive123",
    listing,
    analysis: SAMPLE_ANALYSIS,
    estimate,
    images: [image],
  };

  it("téléverse les images puis crée un produit DRAFT avec prix, SKU, stock et metafields", async () => {
    const { client, operations, uploads, fetchImpl } = fakeShopify();
    const draft = await new ShopifyDraftCreator(client, {
      fetchImpl,
    }).createDraft(input);

    expect(draft).toEqual({
      id: "gid://shopify/Product/42",
      handle: "pokemon-rouge",
      adminUrl: "https://admin.shopify.com/store/boutique-test/products/42",
      created: true,
    });
    expect(uploads).toEqual(["https://upload.test/bucket"]);
    // Rattaché au canal dès la création : activer la fiche depuis l'admin suffit à l'afficher.
    expect(operations.find((o) => o.name === "Publish")?.variables).toEqual({
      id: "gid://shopify/Product/42",
      input: [{ publicationId: "gid://shopify/Publication/1" }],
    });
    const product = operations.find((o) => o.name === "CreateDraft")?.variables
      .input;
    expect(product).toMatchObject({
      status: "DRAFT",
      title: listing.title,
      tags: expect.arrayContaining(["drive-drive123"]),
      files: [
        {
          originalSource: "https://upload.test/bucket/face.png",
          contentType: "IMAGE",
        },
      ],
      variants: [
        {
          price: "74.00",
          sku: listing.sku,
          inventoryPolicy: "DENY",
          inventoryItem: { tracked: true },
          inventoryQuantities: [
            {
              locationId: "gid://shopify/Location/1",
              name: "available",
              quantity: 1,
            },
          ],
        },
      ],
    });
  });

  it("garde le brouillon et signale l'échec quand le rattachement au canal échoue", async () => {
    const { client, fetchImpl } = fakeShopify({
      Publish: {
        publishablePublish: { userErrors: [{ message: "Canal indisponible" }] },
      },
    });
    const draft = await new ShopifyDraftCreator(client, {
      fetchImpl,
    }).createDraft(input);
    expect(draft.created).toBe(true);
    expect(draft.warning).toContain("Canal indisponible");
  });

  it("ne rattache pas au canal un brouillon sans prix", async () => {
    const { client, operations, fetchImpl } = fakeShopify();
    const draft = await new ShopifyDraftCreator(client, {
      fetchImpl,
    }).createDraft({
      ...input,
      estimate: { ...input.estimate, confidence: "low", suggestedPrice: null },
    });
    expect(draft.warning).toContain("cochez le canal");
    expect(operations.some((o) => o.name === "Publish")).toBe(false);
  });

  it("retrouve le brouillon du même dépôt Drive au lieu de le dupliquer", async () => {
    const { client, operations, fetchImpl } = fakeShopify({
      FindBySource: {
        shop: { currencyCode: "EUR" },
        products: {
          nodes: [
            {
              id: "gid://shopify/Product/7",
              handle: "deja",
              tags: ["drive-drive123"],
            },
          ],
        },
      },
    });
    const draft = await new ShopifyDraftCreator(client, {
      fetchImpl,
    }).createDraft(input);

    expect(draft).toMatchObject({
      id: "gid://shopify/Product/7",
      created: false,
    });
    // Un produit existant n'est pas remis sur le canal : il a pu en être retiré volontairement.
    expect(operations.map((o) => o.name)).toEqual(["FindBySource"]);
    expect(operations[0]?.variables).toEqual({ query: 'tag:"drive-drive123"' });
  });

  it("refuse de créer un brouillon si la boutique n'est pas dans la devise des prix", async () => {
    const { client, operations, fetchImpl } = fakeShopify({
      FindBySource: { shop: { currencyCode: "USD" }, products: { nodes: [] } },
    });
    await expect(
      new ShopifyDraftCreator(client, { fetchImpl }).createDraft(input),
    ).rejects.toThrow("La boutique Shopify est en USD");
    expect(operations.map((o) => o.name)).toEqual(["FindBySource"]);
  });

  it("ne rejoue pas la création après une erreur serveur, pour ne pas créer de doublon", async () => {
    const { client, fetchImpl, operations } = fakeShopify();
    const original = fetchImpl.getMockImplementation() ?? fetch;
    fetchImpl.mockImplementation(async (input, init) => {
      if (String(init?.body).includes("mutation CreateDraft")) {
        operations.push({ name: "CreateDraft", variables: {} });
        return new Response("panne", { status: 502 });
      }
      return original(input, init);
    });
    await expect(
      new ShopifyDraftCreator(client, { fetchImpl }).createDraft(input),
    ).rejects.toThrow("502");
    expect(operations.filter((o) => o.name === "CreateDraft")).toHaveLength(1);
  });

  it("échoue avec le message de Shopify quand productSet renvoie des userErrors", async () => {
    const { client, fetchImpl } = fakeShopify({
      CreateDraft: {
        productSet: {
          product: null,
          userErrors: [{ field: ["title"], message: "Titre trop long" }],
        },
      },
    });
    await expect(
      new ShopifyDraftCreator(client, { fetchImpl }).createDraft(input),
    ).rejects.toThrow("Titre trop long");
  });
});

describe("buildMetafields", () => {
  it("expose les 4 metafields custom.* de la spécification et les champs de la fiche", () => {
    const fields = buildMetafields(SAMPLE_ANALYSIS, estimate);
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));

    expect(fields.every((f) => f.namespace === "custom")).toBe(true);
    expect(byKey.condition?.value).toBe("NEAR_MINT");
    expect(byKey.rarity_score?.value).toBe("64");
    expect(byKey.ai_confidence?.value).toBe("92");
    expect(byKey.year?.value).toBe("1985");
    const comps = JSON.parse(byKey.market_comps?.value ?? "{}") as {
      median: number;
      references: { url: string }[];
    };
    expect(comps.median).toBe(67.5);
    expect(comps.references).toHaveLength(3);
  });
});

describe("ShopifyProductPublisher", () => {
  const product = {
    id: "gid://shopify/Product/42",
    title: "Game Boy",
    onlineStoreUrl: null,
  };
  function graphql(
    publications: { id: string; catalog: { title: string } | null }[],
  ) {
    const operations: {
      name: string;
      variables: Record<string, unknown> | undefined;
    }[] = [];
    const responses: Record<string, unknown> = {
      Publications: { publications: { nodes: publications } },
      Publish: { publishablePublish: { userErrors: [] } },
      SetStatus: {
        productUpdate: {
          product: { ...product, status: "ACTIVE" },
          userErrors: [],
        },
      },
    };
    return {
      operations,
      shopify: {
        storeDomain: "boutique-test.myshopify.com",
        async query<T>(
          query: string,
          variables?: Record<string, unknown>,
        ): Promise<T> {
          const name = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
          operations.push({ name, variables });
          return responses[name] as T;
        },
      },
    };
  }

  it("publie sur la Boutique en ligne puis passe le produit en ACTIVE", async () => {
    const { shopify, operations } = graphql([
      {
        id: "gid://shopify/Publication/1",
        catalog: { title: "Point of Sale" },
      },
      { id: "gid://shopify/Publication/2", catalog: { title: "Online Store" } },
    ]);
    const summary = await new ShopifyProductPublisher(shopify).publish(
      product.id,
    );

    expect(summary.status).toBe("ACTIVE");
    expect(operations.map((op) => op.name)).toEqual([
      "Publications",
      "Publish",
      "SetStatus",
    ]);
    expect(operations[1]?.variables).toEqual({
      id: product.id,
      input: [{ publicationId: "gid://shopify/Publication/2" }],
    });
  });

  it("ne publie pas sur un autre canal quand la Boutique en ligne est absente", async () => {
    const { shopify, operations } = graphql([
      {
        id: "gid://shopify/Publication/1",
        catalog: { title: "Point of Sale" },
      },
    ]);
    await expect(
      new ShopifyProductPublisher(shopify).publish(product.id),
    ).rejects.toThrow("SHOPIFY_PUBLICATION_ID");
    expect(operations.map((op) => op.name)).toEqual(["Publications"]);
  });
});

describe("ShopifyCollections", () => {
  function fakeGraphql(existing: string[]) {
    const operations: { name: string; variables: Record<string, unknown> }[] =
      [];
    const shopify = {
      storeDomain: "boutique.myshopify.com",
      async query<T>(
        query: string,
        variables: Record<string, unknown> = {},
      ): Promise<T> {
        const name = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
        operations.push({ name, variables });
        const responses: Record<string, unknown> = {
          FindCollection: {
            collections: {
              nodes: existing.map((title) => ({ id: title, title })),
            },
          },
          CreateCollection: {
            collectionCreate: {
              collection: { id: "gid://shopify/Collection/1" },
              userErrors: [],
            },
          },
          Publications: {
            publications: {
              nodes: [
                {
                  id: "gid://shopify/Publication/9",
                  catalog: { title: "Online Store" },
                },
              ],
            },
          },
          Publish: { publishablePublish: { userErrors: [] } },
        };
        return responses[name] as T;
      },
    };
    return { shopify, operations };
  }

  it("crée et publie la collection automatique d'un propriétaire, une seule fois", async () => {
    const { shopify, operations } = fakeGraphql([
      "Collection de Mathieu et Léa",
    ]);
    const collections = new ShopifyCollections(shopify);

    await collections.ensure(ownerCollection("Mathieu"));
    await collections.ensure(ownerCollection("Mathieu"));

    expect(operations.map((op) => op.name)).toEqual([
      "FindCollection",
      "CreateCollection",
      "Publications",
      "Publish",
    ]);
    expect(operations[1]?.variables.input).toEqual({
      title: "Collection de Mathieu",
      templateSuffix: "collectionneur",
      ruleSet: {
        appliedDisjunctively: false,
        rules: [
          {
            column: "TAG",
            relation: "EQUALS",
            condition: "Collectionneur: Mathieu",
          },
          {
            column: "VARIANT_INVENTORY",
            relation: "GREATER_THAN",
            condition: "0",
          },
        ],
      },
    });
  });

  it("publie sans la recréer une collection existante et n'ouvre pas de rayon « Autre »", async () => {
    const { shopify, operations } = fakeGraphql(["Cobra"]);
    await new ShopifyCollections(shopify).ensure({
      title: "Cobra",
      tag: "Cobra",
    });
    expect(operations.map((op) => op.name)).toEqual([
      "FindCollection",
      "Publications",
      "Publish",
    ]);
    expect(factionCollection("Autre")).toBeUndefined();
    expect(allFactionCollections()).toHaveLength(15);
  });
});

describe("personnage détouré sur la fiche", () => {
  it("dépose le fichier puis le référence dans le metafield custom.hero", async () => {
    const { client, operations, uploads, fetchImpl } = fakeShopify({
      HeroFile: { fileCreate: { files: [{ id: "gid://shopify/MediaImage/7" }], userErrors: [] } },
      HeroMetafield: { metafieldsSet: { userErrors: [] } },
    });
    await new ShopifyHeroStore(client, fetchImpl).attach("gid://shopify/Product/42", image, "Duke");
    expect(uploads).toHaveLength(1);
    expect(operations.map((operation) => operation.name)).toEqual([
      "StagedUploads",
      "HeroFile",
      "HeroMetafield",
    ]);
    expect(operations[2]?.variables.metafields).toEqual([
      {
        ownerId: "gid://shopify/Product/42",
        namespace: "custom",
        key: "hero",
        type: "file_reference",
        value: "gid://shopify/MediaImage/7",
      },
    ]);
  });
});
