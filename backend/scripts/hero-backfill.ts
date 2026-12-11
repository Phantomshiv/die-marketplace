/**
 * Génère le personnage détouré (metafield `custom.hero`) des fiches qui n'en ont pas, à partir de
 * leur première photo. Sert au bandeau animé des collections de propriétaire.
 *   npm run hero:backfill -- [handle-de-collection]
 */
import "dotenv/config";
import { GeminiHeroArtist } from "../src/hero/artist.js";
import { ShopifyClient } from "../src/shopify/client.js";
import { ShopifyHeroStore } from "../src/shopify/hero.js";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} est requis.`);
  return value;
}

const shopify = new ShopifyClient({
  storeDomain: required("SHOPIFY_STORE_DOMAIN"),
  clientId: required("SHOPIFY_CLIENT_ID"),
  clientSecret: required("SHOPIFY_CLIENT_SECRET"),
  apiVersion: process.env.SHOPIFY_API_VERSION?.trim() || "2026-10",
});
const endpoint = process.env.GEMINI_ENDPOINT?.trim();
const model = process.env.HERO_IMAGE_MODEL?.trim() || undefined;
if (model === "off") {
  console.log("HERO_IMAGE_MODEL=off : génération des personnages désactivée, rien à faire.");
  process.exit(0);
}
const artist = new GeminiHeroArtist({
  apiKey: required("GEMINI_API_KEY"),
  model,
  endpoint: endpoint === "vertex" ? "vertex" : "ai-studio",
});
const store = new ShopifyHeroStore(shopify);

const FIELDS = `
  nodes {
    id
    title
    hero: metafield(namespace: "custom", key: "hero") { id }
    featuredMedia { preview { image { url(transform: { maxWidth: 1200 }) } } }
  }
  pageInfo { hasNextPage endCursor }
`;
interface Page {
  nodes: {
    id: string;
    title: string;
    hero: { id: string } | null;
    featuredMedia: { preview: { image: { url: string } | null } | null } | null;
  }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

const handle = process.argv[2];
let after: string | null = null;
do {
  const page: Page | undefined = handle
    ? (
        await shopify.query<{ collectionByHandle: { products: Page } | null }>(
          `query($handle: String!, $after: String) { collectionByHandle(handle: $handle) { products(first: 50, after: $after) { ${FIELDS} } } }`,
          { handle, after },
        )
      ).collectionByHandle?.products
    : (
        await shopify.query<{ products: Page }>(
          `query($after: String) { products(first: 50, after: $after) { ${FIELDS} } }`,
          { after },
        )
      ).products;
  if (!page) throw new Error(`Collection « ${handle} » introuvable.`);
  for (const product of page.nodes) {
    const url = product.featuredMedia?.preview?.image?.url;
    if (product.hero || !url) continue;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`photo illisible (${response.status})`);
      const hero = await artist.draw({
        filename: "photo",
        mimeType: response.headers.get("content-type")?.split(";")[0] ?? "image/jpeg",
        data: Buffer.from(await response.arrayBuffer()),
      });
      if (!hero) {
        console.log(`Inexploitable : ${product.title}`);
        continue;
      }
      await store.attach(product.id, hero, product.title);
      console.log(`Personnage prêt : ${product.title}`);
    } catch (cause) {
      console.log(`Échec : ${product.title} (${cause instanceof Error ? cause.message : String(cause)})`);
    }
  }
  after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
} while (after);
