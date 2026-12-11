/**
 * Crée d'avance dans Shopify un rayon par faction G.I. Joe (collections automatiques par tag).
 * Sans ce script, chaque rayon est créé à l'arrivée de sa première figurine.
 *   npm run shopify:collections
 */
import "dotenv/config";
import { ShopifyClient } from "../src/shopify/client.js";
import {
  allFactionCollections,
  ShopifyCollections,
} from "../src/shopify/collections.js";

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
const collections = new ShopifyCollections(shopify, {
  publicationId: process.env.SHOPIFY_PUBLICATION_ID?.trim() || undefined,
});
for (const spec of allFactionCollections()) {
  await collections.ensure(spec);
  console.log(`Rayon prêt : ${spec.title}`);
}
