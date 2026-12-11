import { describe, expect, it, vi } from "vitest";
import { buildListing } from "../src/listing/listing.js";
import { computeEstimate } from "../src/pricing/engine.js";
import { ShopifyClient, ShopifyGraphqlError } from "../src/shopify/client.js";
import { buildMetafields, ShopifyDraftCreator } from "../src/shopify/draftCreator.js";
import { SAMPLE_ANALYSIS, sampleComparables } from "../src/testing/fakes.js";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const estimate = computeEstimate(sampleComparables().slice(0, 6), "NEAR_MINT", "EUR");
const listing = buildListing(SAMPLE_ANALYSIS, estimate, "JV-1996-PKMNVRSNRG-NM-0A42");
const image = { filename: "face.png", mimeType: "image/png", data: Buffer.from("png") };

/** Faux serveur Shopify : répond selon le nom de l'opération GraphQL. */
function fakeShopify(overrides: Record<string, unknown> = {}) {
  const operations: { name: string; variables: Record<string, unknown> }[] = [];
  const uploads: string[] = [];
  const responses: Record<string, unknown> = {
    FindBySku: { productVariants: { nodes: [] } },
    FirstLocation: { locations: { nodes: [{ id: "gid://shopify/Location/1" }] } },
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
    await client.query("query FirstLocation { locations(first: 1) { nodes { id } } }");
    await client.query("query FirstLocation { locations(first: 1) { nodes { id } } }");

    const tokenCalls = fetchImpl.mock.calls.filter(([url]) => String(url).includes("oauth"));
    expect(tokenCalls).toHaveLength(1);
    const headers = fetchImpl.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(headers["X-Shopify-Access-Token"]).toBe("jeton-de-test");
  });

  it("réessaie quand Shopify répond THROTTLED", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ access_token: "t", expires_in: 86399 }))
      .mockResolvedValueOnce(
        json({ errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] }),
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
    await expect(client.query("query Q { ok }")).rejects.toThrow(ShopifyGraphqlError);
  });
});

describe("ShopifyDraftCreator", () => {
  const input = { listing, analysis: SAMPLE_ANALYSIS, estimate, images: [image] };

  it("téléverse les images puis crée un produit DRAFT avec prix, SKU, stock et metafields", async () => {
    const { client, operations, uploads, fetchImpl } = fakeShopify();
    const draft = await new ShopifyDraftCreator(client, { fetchImpl }).createDraft(input);

    expect(draft).toEqual({
      id: "gid://shopify/Product/42",
      handle: "pokemon-rouge",
      adminUrl: "https://admin.shopify.com/store/boutique-test/products/42",
      created: true,
    });
    expect(uploads).toEqual(["https://upload.test/bucket"]);
    const product = operations.find((o) => o.name === "CreateDraft")?.variables.input;
    expect(product).toMatchObject({
      status: "DRAFT",
      title: listing.title,
      files: [{ originalSource: "https://upload.test/bucket/face.png", contentType: "IMAGE" }],
      variants: [
        {
          price: "74.00",
          sku: listing.sku,
          inventoryPolicy: "DENY",
          inventoryItem: { tracked: true },
          inventoryQuantities: [
            { locationId: "gid://shopify/Location/1", name: "available", quantity: 1 },
          ],
        },
      ],
    });
  });

  it("retrouve un brouillon existant par SKU au lieu de le dupliquer", async () => {
    const { client, operations, fetchImpl } = fakeShopify({
      FindBySku: {
        productVariants: {
          nodes: [{ sku: listing.sku, product: { id: "gid://shopify/Product/7", handle: "deja" } }],
        },
      },
    });
    const draft = await new ShopifyDraftCreator(client, { fetchImpl }).createDraft(input);

    expect(draft).toMatchObject({ id: "gid://shopify/Product/7", created: false });
    expect(operations.map((o) => o.name)).toEqual(["FindBySku"]);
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
    await expect(new ShopifyDraftCreator(client, { fetchImpl }).createDraft(input)).rejects.toThrow(
      "Titre trop long",
    );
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
    expect(byKey.year?.value).toBe("1996");
    const comps = JSON.parse(byKey.market_comps?.value ?? "{}") as {
      median: number;
      references: { url: string }[];
    };
    expect(comps.median).toBe(67.5);
    expect(comps.references).toHaveLength(3);
  });
});
