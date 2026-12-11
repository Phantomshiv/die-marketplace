/**
 * Aperçu local de la validation humaine :
 * `npm run preview [-- photo.jpg [analyse.json [estimation.json]]]`.
 * Sert l'e-mail de validation et les pages d'action sur http://localhost:3100, avec Shopify, Gmail
 * et les prix simulés. Rien n'est envoyé ni publié.
 */
import { readFile } from "node:fs/promises";
import { buildApp } from "../src/app.js";
import type { Comparable, PriceEstimate, ProductImage } from "../src/domain.js";
import { buildListing } from "../src/listing/listing.js";
import { computeEstimate } from "../src/pricing/engine.js";
import { generateSku } from "../src/sku/sku.js";
import {
  FakeMailer,
  FakePublisher,
  SAMPLE_ANALYSIS,
} from "../src/testing/fakes.js";
import { ValidationService } from "../src/validation/service.js";
import { parseVisionResponse } from "../src/vision/prompt.js";

const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const PORT = Number(process.env.PORT ?? 3100);
const [photoPath, analysisPath, estimatePath] = process.argv.slice(2);

const image: ProductImage = photoPath
  ? {
      filename: "photo.jpg",
      mimeType: /\.png$/i.test(photoPath) ? "image/png" : "image/jpeg",
      data: await readFile(photoPath),
    }
  : { filename: "photo.png", mimeType: "image/png", data: PLACEHOLDER_PNG };
const analysis = analysisPath
  ? parseVisionResponse(await readFile(analysisPath, "utf8"))
  : SAMPLE_ANALYSIS;

const comparables: Comparable[] = [48, 55, 59, 64, 70, 78].map(
  (price, index) => ({
    title: `${analysis.nom_objet} (comparable simulé ${index + 1})`,
    price,
    currency: "EUR",
    url: `https://www.ebay.fr/sch/i.html?_nkw=${encodeURIComponent(analysis.requete_marche)}`,
    source: "eBay",
    kind: "sold",
  }),
);
const estimate = estimatePath
  ? (JSON.parse(await readFile(estimatePath, "utf8")) as PriceEstimate)
  : computeEstimate(comparables, analysis.etat, "EUR");
const sku = generateSku({
  category: analysis.categorie,
  year: analysis.annee_estimee,
  name: analysis.nom_objet,
  condition: analysis.etat,
  sourceId: "apercu",
});
const listing = buildListing(analysis, estimate, sku);
const productId = "gid://shopify/Product/1";

const mailer = new FakeMailer();
const publisher = new FakePublisher();
const validation = new ValidationService(mailer, publisher, {
  jwtSecret: "secret-d-apercu-non-utilise-en-production",
  ttlHours: 72,
  // Liens relatifs : l'aperçu fonctionne quelle que soit l'adresse qui l'expose.
  publicBaseUrl: "",
  sender: "boutique@example.com",
  adminEmail: "admin@example.com",
});

const app = buildApp({ validation });
app.get("/", async (_request, reply) => {
  // Chaque affichage repart d'un brouillon neuf et de liens frais.
  publisher.add(productId, listing.title);
  mailer.sent.length = 0;
  await validation.notifyDraft(
    {
      itemId: "apercu",
      itemName: "apercu",
      analysis,
      estimate,
      listing,
      product: { id: productId, handle: "apercu", adminUrl: "", created: true },
    },
    [image],
  );
  const html = (mailer.sent[0]?.html ?? "").replace(
    /cid:[\w-]+/,
    `data:${image.mimeType};base64,${image.data.toString("base64")}`,
  );
  return reply.type("text/html; charset=utf-8").send(html);
});

await app.listen({ port: PORT, host: process.env.HOST ?? "127.0.0.1" });
console.log(`Aperçu de l'e-mail de validation : http://localhost:${PORT}/`);
