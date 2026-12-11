import type {
  Comparable,
  DraftProduct,
  PricingTarget,
  ProductImage,
  VisionAnalysis,
} from "../domain.js";
import type { ComparableJudge, Judgement } from "../pricing/judge.js";
import type { EmailMessage, Mailer } from "../mail/gmail.js";
import type { PriceSource } from "../pricing/sources.js";
import type { DraftCreator, DraftInput } from "../shopify/draftCreator.js";
import type {
  ProductPublisher,
  ProductStatus,
  ProductSummary,
} from "../shopify/publisher.js";
import type { VisionClient } from "../vision/client.js";

export const SAMPLE_ANALYSIS: VisionAnalysis = {
  est_gi_joe: true,
  type_objet: "FIGURINE",
  nom_objet: "Snake Eyes (v2)",
  personnage: "Snake Eyes",
  version: 2,
  conditionnement: "LOOSE",
  categorie: "G.I. Joe",
  marque_licence: "Hasbro",
  annee_estimee: 1985,
  edition_speciale: false,
  etat: "NEAR_MINT",
  defauts_detectes: ["Légère usure de la peinture sur la visière"],
  accessoires: { boite: false, notice: true, complet: true },
  score_confiance: 92,
  score_rarete: 64,
  titre_seo: "G.I. Joe Snake Eyes v2 1985 Hasbro complet avec Timber",
  description:
    "Le commando ninja le plus recherché de la gamme, dans sa version de 1985.\n\nComplet avec Timber, son sabre, son Uzi et son sac à dos.",
  requete_marche: "GI Joe Snake Eyes 1985 complet",
};

export function sampleComparables(): Comparable[] {
  const sold = [58, 62, 65, 70, 74, 79, 420].map((price, index) => ({
    title: `GI Joe Snake Eyes v2 1985 complet lot ${index + 1}`,
    price,
    currency: "EUR",
    url: `https://www.ebay.fr/itm/10000${index}`,
    source: "eBay",
    kind: "sold" as const,
  }));
  return [
    ...sold,
    {
      title: "GI Joe Snake Eyes 1985 complet avec fiche",
      price: 89,
      currency: "EUR",
      url: "https://www.leboncoin.fr/ad/jeux_jouets/200001",
      source: "Leboncoin",
      kind: "active",
    },
    {
      title: "Tasse GI Joe Cobra Commander",
      price: 9,
      currency: "EUR",
      url: "https://www.etsy.com/listing/300001",
      source: "Etsy",
      kind: "active",
    },
  ];
}

export class FakeVision implements VisionClient {
  readonly calls: ProductImage[][] = [];

  constructor(
    private readonly response: VisionAnalysis | Error = SAMPLE_ANALYSIS,
  ) {}

  async analyze(images: ProductImage[]): Promise<VisionAnalysis> {
    this.calls.push(images);
    if (this.response instanceof Error) throw this.response;
    return this.response;
  }
}

export class FakePriceSource implements PriceSource {
  readonly name = "Source simulée";
  readonly queries: string[] = [];

  constructor(
    private readonly response: Comparable[] | Error = sampleComparables(),
  ) {}

  async search(query: string): Promise<Comparable[]> {
    this.queries.push(query);
    if (this.response instanceof Error) throw this.response;
    return this.response;
  }
}

/**
 * Tri simulé, par mots-clés : suffisant pour les tests, le vrai tri est fait par le LLM.
 * Les titres sans indice de version sont tenus pour la bonne version.
 */
export class FakeJudge implements ComparableJudge {
  readonly calls: string[][] = [];

  constructor(private readonly failure?: Error) {}

  async judge(target: PricingTarget, titles: string[]): Promise<Judgement[]> {
    this.calls.push(titles);
    if (this.failure) throw this.failure;
    return titles.map((raw) => {
      const title = raw
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
      const version = /\bv(\d+)\b/.exec(title)?.[1];
      return {
        type: /\blot de\b/.test(title)
          ? "LOT"
          : /\b(pieces?|armes?|accessoires?|canon|cannon|casque|sac a dos)\b/.test(
                title,
              )
            ? "PIECE_OU_ACCESSOIRE"
            : /\b(playset|porte-avions|headquarters)\b/.test(title)
              ? "PLAYSET"
              : /\b(vehicule|vehicle|tiger cat|tiger fly|jeep|tank)\b/.test(
                    title,
                  )
                ? "VEHICULE"
                : /\b(tasse|poster|t-shirt)\b/.test(title)
                  ? "AUTRE"
                  : "FIGURINE",
        samePersonnage: true,
        sameVersion:
          version === undefined ||
          target.version === null ||
          Number(version) === target.version,
        packaging: /\b(moc|mosc|misb|sous blister|scellee?)\b/.test(title)
          ? "SCELLE"
          : /\b(cib|en boite|avec boite)\b/.test(title)
            ? "BOITE"
            : "LOOSE",
        damaged: /\b(cassee?|incomplete?|pour pieces)\b/.test(title),
      };
    });
  }
}

/** Boutique simulée : garde les brouillons en mémoire et dédoublonne par dépôt Drive comme la vraie. */
export class FakeDraftCreator implements DraftCreator {
  readonly drafts: (DraftInput & { product: DraftProduct })[] = [];

  constructor(private readonly failure?: Error) {}

  async createDraft(input: DraftInput): Promise<DraftProduct> {
    if (this.failure) throw this.failure;
    const existing = this.drafts.find(
      (draft) => draft.sourceId === input.sourceId,
    );
    if (existing) return { ...existing.product, created: false };
    const number = this.drafts.length + 1;
    const product: DraftProduct = {
      id: `gid://shopify/Product/${number}`,
      handle: `produit-simule-${number}`,
      adminUrl: `https://admin.shopify.com/store/simulation/products/${number}`,
      created: true,
    };
    this.drafts.push({ ...input, product });
    return product;
  }
}

export class FakeMailer implements Mailer {
  readonly sent: EmailMessage[] = [];

  constructor(private readonly failure?: Error) {}

  async send(message: EmailMessage): Promise<void> {
    if (this.failure) throw this.failure;
    this.sent.push(message);
  }
}

/** Publication simulée : suit le statut des produits en mémoire. */
export class FakePublisher implements ProductPublisher {
  readonly products = new Map<string, ProductSummary>();

  add(
    id: string,
    title: string,
    status: ProductStatus = "DRAFT",
    price = 75,
  ): ProductSummary {
    const product: ProductSummary = {
      id,
      title,
      status,
      adminUrl: `https://admin.shopify.com/store/simulation/products/${id.split("/").pop() ?? ""}`,
      storefrontUrl: undefined,
      price,
    };
    this.products.set(id, product);
    return product;
  }

  async find(productId: string): Promise<ProductSummary | undefined> {
    return this.products.get(productId);
  }

  private update(
    productId: string,
    changes: Partial<ProductSummary>,
  ): ProductSummary {
    const product = this.products.get(productId);
    if (!product) throw new Error("Produit introuvable.");
    const updated = { ...product, ...changes };
    this.products.set(productId, updated);
    return updated;
  }

  async publish(productId: string): Promise<ProductSummary> {
    return this.update(productId, {
      status: "ACTIVE",
      storefrontUrl: `https://simulation.example/products/${productId.split("/").pop() ?? ""}`,
    });
  }

  async archive(productId: string): Promise<ProductSummary> {
    return this.update(productId, { status: "ARCHIVED" });
  }
}
