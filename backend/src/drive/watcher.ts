import type { ProductImage } from "../domain.js";
import { isFolder, type DriveClient, type DriveFile } from "./types.js";

export const PROCESSED_FOLDER_NAME = "Marketplace_Traites";
export const ERRORS_FOLDER_NAME = "Marketplace_Erreurs";

/** Formats acceptés par Shopify et par les LLM Vision. */
const SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_IMAGES_PER_ITEM = 10;

export class UnsupportedImagesError extends Error {
  constructor(itemName: string) {
    super(
      `Aucune image exploitable dans « ${itemName} » (formats acceptés : JPEG, PNG, WebP, GIF).`,
    );
    this.name = "UnsupportedImagesError";
  }
}

/**
 * Un produit à traiter : un sous-dossier ou une image seule, à la racine de l'Inbox ou dans un
 * dossier de collection.
 */
export interface InboxItem {
  id: string;
  name: string;
  kind: "folder" | "file";
  images: DriveFile[];
  /** Dossier Drive qui contient l'élément : l'Inbox ou un dossier de collection. */
  parentId: string;
  /** Propriétaire, quand l'élément vient d'un dossier « Collection - Nom ». */
  owner?: string;
}

/** « Collection - Mathieu » -> « Mathieu ». Un tel dossier regroupe les figurines d'un propriétaire. */
export function collectionOwner(folderName: string): string | undefined {
  const owner = /^collection\s*[-–—:]\s*(.+)$/i
    .exec(folderName.trim())?.[1]
    ?.trim();
  return owner ? owner.replace(/\s+/g, " ") : undefined;
}

export interface DriveFolders {
  inbox: string;
  processed: string;
  errors: string;
}

export interface FolderConfig {
  inboxId: string;
  processedId?: string | undefined;
  errorsId?: string | undefined;
}

async function findOrCreate(
  drive: DriveClient,
  name: string,
  parentId: string,
): Promise<string> {
  const existing = (await drive.listChildren(parentId)).find(
    (file) => isFolder(file) && file.name === name,
  );
  return (existing ?? (await drive.createFolder(name, parentId))).id;
}

/** Les dossiers Traités et Erreurs sont, par défaut, des sous-dossiers de l'Inbox créés au besoin. */
export async function resolveFolders(
  drive: DriveClient,
  config: FolderConfig,
): Promise<DriveFolders> {
  return {
    inbox: config.inboxId,
    processed:
      config.processedId ??
      (await findOrCreate(drive, PROCESSED_FOLDER_NAME, config.inboxId)),
    errors:
      config.errorsId ??
      (await findOrCreate(drive, ERRORS_FOLDER_NAME, config.inboxId)),
  };
}

function isImage(file: DriveFile): boolean {
  return file.mimeType.startsWith("image/");
}

export interface ListOptions {
  /** Délai sans modification avant traitement, pour ne pas saisir un dépôt en cours. */
  settleMs?: number;
  now?: () => number;
}

/** Liste les produits prêts à être traités. Les éléments déplacés n'y figurent plus : la scrutation est idempotente. */
export async function listInboxItems(
  drive: DriveClient,
  folders: DriveFolders,
  options: ListOptions = {},
): Promise<InboxItem[]> {
  const { settleMs = 0, now = Date.now } = options;
  const settled = (file: DriveFile): boolean =>
    now() - Date.parse(file.modifiedTime) >= settleMs;

  const collect = async (
    parentId: string,
    owner?: string,
  ): Promise<InboxItem[]> => {
    const items: InboxItem[] = [];
    const base = { parentId, ...(owner ? { owner } : {}) };
    for (const entry of await drive.listChildren(parentId)) {
      if (entry.id === folders.processed || entry.id === folders.errors)
        continue;
      if (isFolder(entry)) {
        if (
          entry.name === PROCESSED_FOLDER_NAME ||
          entry.name === ERRORS_FOLDER_NAME
        )
          continue;
        const entryOwner = owner ? undefined : collectionOwner(entry.name);
        if (entryOwner) {
          // Le dossier de collection reste en place : seuls ses éléments sont traités et archivés.
          items.push(...(await collect(entry.id, entryOwner)));
          continue;
        }
        const children = await drive.listChildren(entry.id);
        const images = children.filter(isImage);
        // Un dossier vide est sans doute en cours de dépôt : on attend qu'il contienne une image.
        if (images.length === 0 || ![entry, ...children].every(settled))
          continue;
        items.push({
          id: entry.id,
          name: entry.name,
          kind: "folder",
          images,
          ...base,
        });
      } else if (isImage(entry) && settled(entry)) {
        items.push({
          id: entry.id,
          name: entry.name,
          kind: "file",
          images: [entry],
          ...base,
        });
      }
    }
    return items;
  };
  return collect(folders.inbox);
}

export async function downloadImages(
  drive: DriveClient,
  item: InboxItem,
): Promise<ProductImage[]> {
  const usable = item.images
    .filter((file) => SUPPORTED_IMAGE_TYPES.has(file.mimeType))
    .slice(0, MAX_IMAGES_PER_ITEM);
  if (usable.length === 0) throw new UnsupportedImagesError(item.name);
  return Promise.all(
    usable.map(async (file) => ({
      filename: file.name,
      mimeType: file.mimeType,
      data: await drive.download(file.id),
    })),
  );
}

export async function archiveProcessed(
  drive: DriveClient,
  folders: DriveFolders,
  item: InboxItem,
): Promise<void> {
  await drive.move(item.id, item.parentId, folders.processed);
}

/** Déplace l'élément vers Erreurs et y dépose un fichier `.txt` décrivant l'échec. */
export async function archiveFailed(
  drive: DriveClient,
  folders: DriveFolders,
  item: InboxItem,
  log: string,
): Promise<void> {
  await drive.move(item.id, item.parentId, folders.errors);
  if (item.kind === "folder") {
    await drive.createTextFile("erreur.txt", log, item.id);
  } else {
    await drive.createTextFile(`${item.name}.erreur.txt`, log, folders.errors);
  }
}
