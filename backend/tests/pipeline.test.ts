import { describe, expect, it, vi } from "vitest";
import { resolveFolders } from "../src/drive/watcher.js";
import { runOnce, type PipelineDeps } from "../src/pipeline/pipeline.js";
import { createPricingEngine } from "../src/pricing/engine.js";
import {
  FakeDraftCreator,
  FakeJudge,
  FakePriceSource,
  FakeVision,
  SAMPLE_ANALYSIS,
} from "../src/testing/fakes.js";
import { MemoryDrive } from "../src/testing/memoryDrive.js";

const png = Buffer.from("png");

async function setup(overrides: Partial<PipelineDeps> = {}) {
  const drive = new MemoryDrive();
  const inbox = drive.addRootFolder("Inbox");
  const folders = await resolveFolders(drive, { inboxId: inbox.id });
  const drafts = new FakeDraftCreator();
  const vision = new FakeVision();
  const deps: PipelineDeps = {
    drive,
    folders,
    vision,
    pricing: createPricingEngine({
      sources: [new FakePriceSource()],
      judge: new FakeJudge(),
      currency: "EUR",
    }),
    drafts,
    ...overrides,
  };
  return { drive, inbox, folders, drafts, vision, deps };
}

describe("pipeline", () => {
  it("transforme un dossier de photos en brouillon Shopify et l'archive dans Traités", async () => {
    const onDraftCreated = vi.fn(async () => undefined);
    const { drive, inbox, folders, drafts, vision, deps } = await setup({
      onDraftCreated,
    });
    const item = await drive.createFolder("item_001", inbox.id);
    drive.addFile("face.jpg", "image/jpeg", item.id, png);
    drive.addFile("dos.jpg", "image/jpeg", item.id, png);

    const [outcome] = await runOnce(deps);

    expect(outcome?.status).toBe("processed");
    expect(vision.calls[0]).toHaveLength(2);
    expect(drafts.drafts).toHaveLength(1);
    const draft = drafts.drafts[0];
    expect(draft?.listing.sku).toMatch(/^JOE-1985-SNKEYESV2-NM-[0-9A-Z]{4}$/);
    expect(draft?.listing.descriptionHtml).toContain("Transparence sur l'état");
    expect(draft?.listing.descriptionHtml).toContain(
      "Légère usure de la peinture",
    );
    expect(draft?.estimate.suggestedPrice).toBe(74);
    expect(draft?.images).toHaveLength(2);
    expect(drive.parentOf(item.id)).toBe(folders.processed);
    expect(onDraftCreated).toHaveBeenCalledTimes(1);
    expect(await runOnce(deps)).toEqual([]);
  });

  it("traite une image seule à la racine", async () => {
    const { drive, inbox, folders, drafts, deps } = await setup();
    const file = drive.addFile("gameboy.png", "image/png", inbox.id, png);

    await runOnce(deps);

    expect(drafts.drafts).toHaveLength(1);
    expect(drive.parentOf(file.id)).toBe(folders.processed);
  });

  it("déplace un dossier en échec dans Erreurs avec un log .txt", async () => {
    const vision = new FakeVision(new Error("quota LLM dépassé"));
    const { drive, inbox, folders, drafts, deps } = await setup({ vision });
    const item = await drive.createFolder("item_002", inbox.id);
    drive.addFile("face.jpg", "image/jpeg", item.id, png);

    const [outcome] = await runOnce(deps);

    expect(outcome?.status).toBe("failed");
    expect(drafts.drafts).toHaveLength(0);
    expect(drive.parentOf(item.id)).toBe(folders.errors);
    const log = (await drive.listChildren(item.id)).find(
      (f) => f.name === "erreur.txt",
    );
    expect(log && drive.readText(log.id)).toMatch(
      /Étape : vision[\s\S]*quota LLM dépassé/,
    );
  });

  it("dépose le log à côté d'une image seule en échec et continue avec les suivantes", async () => {
    const { drive, inbox, folders, drafts, deps } = await setup();
    const bad = drive.addFile("photo.heic", "image/heic", inbox.id, png);
    drive.addFile("ok.png", "image/png", inbox.id, png);

    const outcomes = await runOnce(deps);

    expect(outcomes.map((o) => o.status)).toEqual(["failed", "processed"]);
    expect(drive.parentOf(bad.id)).toBe(folders.errors);
    const names = (await drive.listChildren(folders.errors)).map((f) => f.name);
    expect(names).toContain("photo.heic.erreur.txt");
    expect(drafts.drafts).toHaveLength(1);
  });

  it("ne duplique pas le brouillon ni la notification quand le même dépôt est retraité", async () => {
    const onDraftCreated = vi.fn(async () => undefined);
    const { drive, inbox, folders, drafts, deps } = await setup({
      onDraftCreated,
    });
    const file = drive.addFile("gameboy.png", "image/png", inbox.id, png);

    await runOnce(deps);
    await drive.move(file.id, folders.processed, folders.inbox);
    await runOnce(deps);

    expect(drafts.drafts).toHaveLength(1);
    expect(onDraftCreated).toHaveBeenCalledTimes(1);
  });

  it("indique où valider le brouillon quand l'e-mail ne part pas", async () => {
    const { drive, inbox, folders, drafts, deps } = await setup({
      onDraftCreated: async () => {
        throw new Error("Gmail a répondu 500");
      },
    });
    const file = drive.addFile("gameboy.png", "image/png", inbox.id, png);

    const [outcome] = await runOnce(deps);

    expect(drafts.drafts).toHaveLength(1);
    expect(outcome?.status).toBe("failed");
    if (outcome?.status !== "failed") return;
    expect(outcome.error.message).toContain("E-mail de validation non envoyé");
    expect(outcome.error.message).toContain(drafts.drafts[0]?.product.adminUrl);
    expect(drive.parentOf(file.id)).not.toBe(folders.inbox);
  });

  it("rattache les figurines d'un dossier « Collection - Nom » à leur propriétaire", async () => {
    const ensure = vi.fn(async () => undefined);
    const { drive, inbox, folders, drafts, deps } = await setup({
      collections: { ensure },
    });
    const mathieu = await drive.createFolder("Collection - Mathieu", inbox.id);
    const single = drive.addFile(
      "snake-eyes.jpg",
      "image/jpeg",
      mathieu.id,
      png,
    );
    const multi = await drive.createFolder("storm-shadow", mathieu.id);
    drive.addFile("face.jpg", "image/jpeg", multi.id, png);
    drive.addFile("hors-collection.jpg", "image/jpeg", inbox.id, png);

    const outcomes = await runOnce(deps);

    expect(outcomes.map((o) => o.status)).toEqual([
      "processed",
      "processed",
      "processed",
    ]);
    const owners = drafts.drafts.map((draft) => draft.listing.owner);
    expect(owners.filter((owner) => owner === "Mathieu")).toHaveLength(2);
    expect(owners.filter((owner) => owner === undefined)).toHaveLength(1);
    const owned = drafts.drafts.find(
      (draft) => draft.listing.owner === "Mathieu",
    );
    expect(owned?.listing.tags).toContain("Collectionneur: Mathieu");
    expect(owned?.listing.tags).toContain("G.I. Joe");
    expect(ensure).toHaveBeenCalledWith({ title: "G.I. Joe", tag: "G.I. Joe" });
    expect(ensure).toHaveBeenCalledWith({
      title: "Collection de Mathieu",
      tag: "Collectionneur: Mathieu",
      templateSuffix: "collectionneur",
      inStockOnly: true,
    });
    // Les éléments quittent le dossier de collection, qui reste dans l'Inbox pour les dépôts suivants.
    expect(drive.parentOf(single.id)).toBe(folders.processed);
    expect(drive.parentOf(multi.id)).toBe(folders.processed);
    expect(drive.parentOf(mathieu.id)).toBe(inbox.id);
    expect(await runOnce(deps)).toEqual([]);
  });

  it("refuse un objet qui n'est pas du G.I. Joe", async () => {
    const vision = new FakeVision({
      ...SAMPLE_ANALYSIS,
      est_gi_joe: false,
      nom_objet: "Game Boy",
    });
    const { drive, inbox, folders, drafts, deps } = await setup({ vision });
    const file = drive.addFile("game-boy.jpg", "image/jpeg", inbox.id, png);

    const [outcome] = await runOnce(deps);

    expect(outcome?.status).toBe("failed");
    expect(outcome?.status === "failed" && outcome.error.message).toContain(
      "n'est pas un article G.I. Joe accepté",
    );
    expect(drafts.drafts).toHaveLength(0);
    expect(drive.parentOf(file.id)).toBe(folders.errors);
  });

  it("accepte un véhicule G.I. Joe et le range sous son type de produit", async () => {
    const vision = new FakeVision({
      ...SAMPLE_ANALYSIS,
      type_objet: "VEHICULE",
      nom_objet: "Night Storm (Night Force)",
      personnage: "Night Storm",
      version: null,
    });
    const { drive, inbox, drafts, deps } = await setup({ vision });
    drive.addFile("night-storm.jpg", "image/jpeg", inbox.id, png);

    const [outcome] = await runOnce(deps);

    expect(outcome?.status).toBe("processed");
    expect(drafts.drafts[0]?.listing.productType).toBe("Véhicule G.I. Joe");
  });

  it("indique le dossier de collection où redéposer une figurine en échec", async () => {
    const vision = new FakeVision(new Error("quota LLM dépassé"));
    const { drive, inbox, folders, deps } = await setup({ vision });
    const mathieu = await drive.createFolder("Collection - Mathieu", inbox.id);
    const item = await drive.createFolder("duke", mathieu.id);
    drive.addFile("face.jpg", "image/jpeg", item.id, png);

    await runOnce(deps);

    expect(drive.parentOf(item.id)).toBe(folders.errors);
    const log = (await drive.listChildren(item.id)).find(
      (f) => f.name === "erreur.txt",
    );
    expect(log && drive.readText(log.id)).toContain(
      "dossier « Collection - Mathieu »",
    );
  });

  it("attache le personnage détouré à la fiche créée, sans bloquer la fiche s'il échoue", async () => {
    const hero = { filename: "personnage.png", mimeType: "image/png", data: png };
    const attach = vi.fn(async () => undefined);
    const ok = await setup({ hero: { artist: { draw: async () => hero }, store: { attach } } });
    const draw = vi.spyOn(ok.deps.hero?.artist ?? { draw: async () => null }, "draw");
    const item = await ok.drive.createFolder("duke", ok.inbox.id);
    ok.drive.addFile("1-anim.gif", "image/gif", item.id, png);
    ok.drive.addFile("2-face.jpg", "image/jpeg", item.id, png);
    await runOnce(ok.deps);
    expect(draw.mock.calls[0]?.[0].mimeType).toBe("image/jpeg");
    expect(attach).toHaveBeenCalledWith(ok.drafts.drafts[0]?.product.id, hero, expect.any(String));

    const error = vi.fn();
    const failing = await setup({
      hero: {
        artist: {
          draw: async () => {
            throw new Error("quota image dépassé");
          },
        },
        store: { attach },
      },
      logger: { info: () => undefined, error },
    });
    failing.drive.addFile("duke.jpg", "image/jpeg", failing.inbox.id, png);
    const [outcome] = await runOnce(failing.deps);
    expect(outcome?.status).toBe("processed");
    expect(error).toHaveBeenCalledWith(expect.stringContaining("quota image dépassé"));
  });
});
