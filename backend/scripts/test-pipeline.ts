/**
 * Simulation locale du pipeline complet : `npm run test:pipeline [-- chemin/vers/image-ou-dossier]`.
 * Tout est simulé en mémoire (Drive, Vision, prix, Shopify) : aucun appel réseau, aucune clé requise.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { resolveFolders } from "../src/drive/watcher.js";
import { formatPrice } from "../src/listing/listing.js";
import { runOnce } from "../src/pipeline/pipeline.js";
import { createPricingEngine } from "../src/pricing/engine.js";
import { FakeDraftCreator, FakePriceSource, FakeVision } from "../src/testing/fakes.js";
import { MemoryDrive } from "../src/testing/memoryDrive.js";

const MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

// PNG 1x1 utilisé quand aucun chemin n'est fourni.
const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

async function seedInbox(drive: MemoryDrive, inboxId: string, path: string | undefined) {
  if (!path) {
    const folder = await drive.createFolder("item_001", inboxId);
    drive.addFile("face.png", "image/png", folder.id, PLACEHOLDER_PNG);
    drive.addFile("dos.png", "image/png", folder.id, PLACEHOLDER_PNG);
    return;
  }
  const add = async (file: string, parentId: string): Promise<void> => {
    const mimeType = MIME_TYPES[extname(file).toLowerCase()];
    if (mimeType) drive.addFile(basename(file), mimeType, parentId, await readFile(file));
  };
  if ((await stat(path)).isDirectory()) {
    const folder = await drive.createFolder(basename(path), inboxId);
    for (const name of (await readdir(path)).sort()) await add(join(path, name), folder.id);
  } else {
    await add(path, inboxId);
  }
}

async function main(): Promise<void> {
  const drive = new MemoryDrive();
  const inbox = drive.addRootFolder("Marketplace_Inbox");
  await seedInbox(drive, inbox.id, process.argv[2]);

  const folders = await resolveFolders(drive, { inboxId: inbox.id });
  const drafts = new FakeDraftCreator();
  const outcomes = await runOnce({
    drive,
    folders,
    vision: new FakeVision(),
    pricing: createPricingEngine({ sources: [new FakePriceSource()], currency: "EUR" }),
    drafts,
  });

  if (outcomes.length === 0) {
    console.error("Aucune image exploitable trouvée (JPEG, PNG, WebP ou GIF).");
    process.exitCode = 1;
    return;
  }
  for (const outcome of outcomes) {
    if (outcome.status === "failed") {
      console.error(`ÉCHEC ${outcome.item.name} : ${outcome.error.message}`);
      process.exitCode = 1;
      continue;
    }
    const { analysis, estimate, listing, product } = outcome.result;
    const { currency } = estimate;
    console.log(`Élément        : ${outcome.item.name} (${outcome.item.images.length} photo(s))`);
    console.log(
      `Objet          : ${analysis.nom_objet} (${analysis.categorie}, ${analysis.annee_estimee ?? "année inconnue"})`,
    );
    console.log(`État           : ${analysis.etat}, confiance ${analysis.score_confiance} %`);
    console.log(`SKU            : ${listing.sku}`);
    console.log(`Titre          : ${listing.title}`);
    console.log(
      `Marché         : bas ${formatPrice(estimate.low, currency)}, médian ${formatPrice(estimate.median, currency)}, haut ${formatPrice(estimate.high, currency)} (${estimate.sampleSize} comparables)`,
    );
    console.log(
      `Prix suggéré   : ${formatPrice(estimate.suggestedPrice, currency)} (coefficient ${estimate.conditionCoefficient})`,
    );
    for (const reference of estimate.references) {
      console.log(`  comparable   : ${formatPrice(reference.price, currency)} ${reference.url}`);
    }
    console.log(`Brouillon      : ${product.id} (DRAFT simulé) ${product.adminUrl}`);
    console.log(
      `Archivage      : déplacé dans Marketplace_Traites = ${drive.parentOf(outcome.item.id) === folders.processed}`,
    );
  }
}

await main();
