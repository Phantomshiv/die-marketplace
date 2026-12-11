import type {
  PipelineResult,
  PricingTarget,
  ProductImage,
  VisionAnalysis,
} from "../domain.js";
import {
  archiveFailed,
  archiveProcessed,
  downloadImages,
  listInboxItems,
  type DriveFolders,
  type InboxItem,
  type ListOptions,
} from "../drive/watcher.js";
import type { DriveClient } from "../drive/types.js";
import type { HeroArtist } from "../hero/artist.js";
import { buildListing } from "../listing/listing.js";
import type { PricingEngine } from "../pricing/engine.js";
import {
  factionCollection,
  ownerCollection,
  type CollectionManager,
} from "../shopify/collections.js";
import type { DraftCreator } from "../shopify/draftCreator.js";
import type { HeroStore } from "../shopify/hero.js";
import { generateSku } from "../sku/sku.js";
import type { VisionClient } from "../vision/client.js";

export interface PipelineLogger {
  info(message: string): void;
  error(message: string): void;
}

export interface PipelineDeps {
  drive: DriveClient;
  folders: DriveFolders;
  vision: VisionClient;
  pricing: PricingEngine;
  drafts: DraftCreator;
  /** Rayons par faction et vitrines par propriétaire, créés à la première figurine concernée. */
  collections?: CollectionManager;
  /** Personnage détouré du bandeau des pièces maîtresses ; absent, le thème montre la photo. */
  hero?: { artist: HeroArtist; store: HeroStore };
  logger?: PipelineLogger;
  /** Appelé après création du brouillon : envoi de l'e-mail de validation. */
  onDraftCreated?: (
    result: PipelineResult,
    images: ProductImage[],
  ) => Promise<void>;
  now?: () => Date;
}

export type ItemOutcome =
  | { status: "processed"; item: InboxItem; result: PipelineResult }
  | { status: "failed"; item: InboxItem; error: Error };

/** À défaut de `personnage`, le nom de code est repris de `nom_objet` sans sa version : « Dusty (v2) » -> « Dusty ». */
export function pricingTarget(analysis: VisionAnalysis): PricingTarget {
  const character =
    analysis.personnage ||
    analysis.nom_objet
      .replace(/\(.*?\)/g, " ")
      .replace(/\bv\d+\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  return {
    query: analysis.requete_marche,
    kind: analysis.type_objet,
    character,
    version: analysis.version,
    year: analysis.annee_estimee,
    faction: analysis.categorie,
    packaging: analysis.conditionnement,
    complete: analysis.accessoires.complet,
    condition: analysis.etat,
  };
}

type Step =
  "téléchargement" | "vision" | "pricing" | "shopify" | "notification";

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export function formatErrorLog(
  item: InboxItem,
  step: Step,
  error: Error,
  date: Date,
): string {
  return [
    `Date : ${date.toISOString()}`,
    `Élément : ${item.name} (${item.id})`,
    `Étape : ${step}`,
    `Erreur : ${error.name} : ${error.message}`,
    "",
    item.owner
      ? `Corrigez le problème puis redéposez l'élément dans le dossier « Collection - ${item.owner} » de l'Inbox pour relancer le traitement et le garder dans cette collection.`
      : "Corrigez le problème puis redéposez l'élément dans l'Inbox pour relancer le traitement.",
    "",
  ].join("\n");
}

/** Photos -> analyse -> prix -> SKU et fiche -> brouillon Shopify. Aucun effet de bord sur Drive. */
export async function analyzeItem(
  deps: PipelineDeps,
  item: InboxItem,
  onStep: (step: Step) => void = () => undefined,
): Promise<PipelineResult> {
  onStep("téléchargement");
  const images = await downloadImages(deps.drive, item);

  onStep("vision");
  const analysis = await deps.vision.analyze(images);
  if (!analysis.est_gi_joe) {
    throw new Error(
      `« ${analysis.nom_objet} » n'est pas un article G.I. Joe accepté : la boutique ne prend que des figurines, véhicules et playsets G.I. Joe entiers.`,
    );
  }

  onStep("pricing");
  const estimate = await deps.pricing.estimate(pricingTarget(analysis));

  onStep("shopify");
  const sku = generateSku({
    category: analysis.categorie,
    year: analysis.annee_estimee,
    name: analysis.nom_objet,
    condition: analysis.etat,
    sourceId: item.id,
  });
  const listing = buildListing(analysis, estimate, sku, item.owner);
  const product = await deps.drafts.createDraft({
    sourceId: item.id,
    listing,
    analysis,
    estimate,
    images,
  });
  if (product.warning) deps.logger?.error(product.warning);

  // Le modèle d'image ne lit pas les GIF : première photo qu'il sait lire.
  const photo = images.find((image) => image.mimeType !== "image/gif");
  if (product.created && deps.hero && photo) {
    try {
      const hero = await deps.hero.artist.draw(photo);
      if (hero) await deps.hero.store.attach(product.id, hero, listing.title);
      else deps.logger?.error(`Personnage de « ${listing.title} » inexploitable : le bandeau montrera la photo.`);
    } catch (cause) {
      // Décor du bandeau : son échec ne doit pas bloquer la fiche.
      deps.logger?.error(`Personnage de « ${listing.title} » non généré : ${toError(cause).message}`);
    }
  }

  if (deps.collections) {
    const specs = [
      factionCollection(analysis.categorie),
      item.owner ? ownerCollection(item.owner) : undefined,
    ];
    for (const spec of specs) {
      if (!spec) continue;
      try {
        await deps.collections.ensure(spec);
      } catch (cause) {
        // Le brouillon existe : la collection sera retentée à la prochaine figurine concernée.
        deps.logger?.error(
          `Collection « ${spec.title} » non créée : ${toError(cause).message}`,
        );
      }
    }
  }

  const result = {
    itemId: item.id,
    itemName: item.name,
    ...(item.owner ? { owner: item.owner } : {}),
    analysis,
    estimate,
    listing,
    product,
  };
  if (product.created && deps.onDraftCreated) {
    onStep("notification");
    try {
      await deps.onDraftCreated(result, images);
    } catch (cause) {
      // Redéposer l'élément retrouverait le brouillon sans renvoyer d'e-mail : le log dit où valider.
      throw new Error(
        `E-mail de validation non envoyé (${toError(cause).message}). Le brouillon existe déjà : ` +
          `validez-le directement dans l'admin Shopify, ${product.adminUrl}`,
        { cause },
      );
    }
  }
  return result;
}

/** Traite un élément et l'archive dans Traités ou, avec un log `.txt`, dans Erreurs. */
export async function processItem(
  deps: PipelineDeps,
  item: InboxItem,
): Promise<ItemOutcome> {
  let step: Step = "téléchargement";
  try {
    const result = await analyzeItem(deps, item, (current) => {
      step = current;
    });
    await archiveProcessed(deps.drive, deps.folders, item);
    deps.logger?.info(`« ${item.name} » -> brouillon ${result.listing.sku}`);
    return { status: "processed", item, result };
  } catch (cause) {
    const error = toError(cause);
    deps.logger?.error(
      `« ${item.name} » en échec (${step}) : ${error.message}`,
    );
    try {
      const log = formatErrorLog(
        item,
        step,
        error,
        (deps.now ?? (() => new Date()))(),
      );
      await archiveFailed(deps.drive, deps.folders, item, log);
    } catch (archiveError) {
      deps.logger?.error(
        `Archivage de « ${item.name} » impossible : ${toError(archiveError).message}`,
      );
    }
    return { status: "failed", item, error };
  }
}

/** Un passage sur l'Inbox ; les éléments sont traités un par un pour ménager les quotas. */
export async function runOnce(
  deps: PipelineDeps,
  options: ListOptions = {},
): Promise<ItemOutcome[]> {
  const outcomes: ItemOutcome[] = [];
  for (const item of await listInboxItems(deps.drive, deps.folders, options)) {
    outcomes.push(await processItem(deps, item));
  }
  return outcomes;
}

export interface Poller {
  stop(): void;
}

/** Scrutation périodique ; un passage ne démarre jamais tant que le précédent n'est pas fini. */
export function startPolling(
  run: () => Promise<unknown>,
  intervalMs: number,
  onError: (error: Error) => void,
): Poller {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const tick = async (): Promise<void> => {
    try {
      await run();
    } catch (error) {
      onError(toError(error));
    }
    if (!stopped) timer = setTimeout(() => void tick(), intervalMs);
  };
  void tick();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
