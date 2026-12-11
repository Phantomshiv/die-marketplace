import { describe, expect, it } from "vitest";
import {
  downloadImages,
  ERRORS_FOLDER_NAME,
  listInboxItems,
  PROCESSED_FOLDER_NAME,
  resolveFolders,
  UnsupportedImagesError,
} from "../src/drive/watcher.js";
import { MemoryDrive } from "../src/testing/memoryDrive.js";

const png = Buffer.from("png");

async function setup(now: () => number = Date.now) {
  const drive = new MemoryDrive(now);
  const inbox = drive.addRootFolder("Inbox");
  const folders = await resolveFolders(drive, { inboxId: inbox.id });
  return { drive, inbox, folders };
}

describe("resolveFolders", () => {
  it("crée Traités et Erreurs sous l'Inbox une seule fois", async () => {
    const { drive, inbox, folders } = await setup();
    const again = await resolveFolders(drive, { inboxId: inbox.id });
    expect(again).toEqual(folders);
    expect(
      (await drive.listChildren(inbox.id)).map((f) => f.name).sort(),
    ).toEqual([ERRORS_FOLDER_NAME, PROCESSED_FOLDER_NAME]);
  });

  it("utilise les dossiers fournis explicitement", async () => {
    const { drive, inbox } = await setup();
    const folders = await resolveFolders(drive, {
      inboxId: inbox.id,
      processedId: "traites",
      errorsId: "erreurs",
    });
    expect(folders).toEqual({
      inbox: inbox.id,
      processed: "traites",
      errors: "erreurs",
    });
  });
});

describe("listInboxItems", () => {
  it("un sous-dossier = un produit, une image seule = un produit", async () => {
    const { drive, inbox, folders } = await setup();
    const item = await drive.createFolder("item_001", inbox.id);
    drive.addFile("face.jpg", "image/jpeg", item.id, png);
    drive.addFile("dos.jpg", "image/jpeg", item.id, png);
    drive.addFile("notes.txt", "text/plain", item.id, png);
    drive.addFile("seule.png", "image/png", inbox.id, png);
    drive.addFile("facture.pdf", "application/pdf", inbox.id, png);
    await drive.createFolder("vide", inbox.id);
    drive.addFile("ancien.png", "image/png", folders.processed, png);

    const items = await listInboxItems(drive, folders);
    expect(items.map((i) => [i.name, i.kind, i.images.length])).toEqual([
      ["item_001", "folder", 2],
      ["seule.png", "file", 1],
    ]);
  });

  it("attend la fin d'un dépôt en cours", async () => {
    let clock = 1_000_000;
    const { drive, inbox, folders } = await setup(() => clock);
    const item = await drive.createFolder("item_001", inbox.id);
    drive.addFile("face.jpg", "image/jpeg", item.id, png);
    const options = { settleMs: 60_000, now: () => clock };

    expect(await listInboxItems(drive, folders, options)).toHaveLength(0);
    clock += 60_000;
    expect(await listInboxItems(drive, folders, options)).toHaveLength(1);
  });
});

describe("downloadImages", () => {
  it("refuse un produit sans image dans un format accepté", async () => {
    const { drive, inbox, folders } = await setup();
    drive.addFile("photo.heic", "image/heic", inbox.id, png);
    const [item] = await listInboxItems(drive, folders);
    if (!item) throw new Error("élément attendu");
    await expect(downloadImages(drive, item)).rejects.toThrow(
      UnsupportedImagesError,
    );
  });
});
