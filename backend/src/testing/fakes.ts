import type {
  Comparable,
  DraftProduct,
  ProductImage,
  VisionAnalysis,
} from "../domain.js";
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
  nom_objet: "Pokémon Version Rouge",
  categorie: "Jeux vidéo",
  marque_licence: "Nintendo",
  annee_estimee: 1996,
  edition_speciale: false,
  etat: "NEAR_MINT",
  defauts_detectes: ["Légère usure de l'étiquette dans le coin supérieur droit"],
  accessoires: { boite: true, notice: true, complet: true },
  score_confiance: 92,
  score_rarete: 64,
  titre_seo: "Pokémon Version Rouge Game Boy complet en boîte (1996)",
  description:
    "La cartouche qui a lancé la Pokémania, dans sa boîte d'origine.\n\nUn classique de la Game Boy, testé et prêt à reprendre la route de Bourg Palette.",
  requete_marche: "Pokémon Rouge Game Boy boîte",
};

export function sampleComparables(): Comparable[] {
  const sold = [58, 62, 65, 70, 74, 79, 420].map((price, index) => ({
    title: `Pokémon Version Rouge Game Boy en boîte lot ${index + 1}`,
    price,
    currency: "EUR",
    url: `https://www.ebay.fr/itm/10000${index}`,
    source: "eBay",
    kind: "sold" as const,
  }));
  return [
    ...sold,
    {
      title: "Pokémon Rouge Game Boy boîte et notice",
      price: 89,
      currency: "EUR",
      url: "https://www.leboncoin.fr/ad/jeux_video/200001",
      source: "Leboncoin",
      kind: "active",
    },
    {
      title: "Coque iPhone Pikachu",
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

  constructor(private readonly response: VisionAnalysis | Error = SAMPLE_ANALYSIS) {}

  async analyze(images: ProductImage[]): Promise<VisionAnalysis> {
    this.calls.push(images);
    if (this.response instanceof Error) throw this.response;
    return this.response;
  }
}

export class FakePriceSource implements PriceSource {
  readonly name = "Source simulée";
  readonly queries: string[] = [];

  constructor(private readonly response: Comparable[] | Error = sampleComparables()) {}

  async search(query: string): Promise<Comparable[]> {
    this.queries.push(query);
    if (this.response instanceof Error) throw this.response;
    return this.response;
  }
}

/** Boutique simulée : garde les brouillons en mémoire et dédoublonne par dépôt Drive comme la vraie. */
export class FakeDraftCreator implements DraftCreator {
  readonly drafts: (DraftInput & { product: DraftProduct })[] = [];

  constructor(private readonly failure?: Error) {}

  async createDraft(input: DraftInput): Promise<DraftProduct> {
    if (this.failure) throw this.failure;
    const existing = this.drafts.find((draft) => draft.sourceId === input.sourceId);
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
  ): ProductSummary {
    const product: ProductSummary = {
      id,
      title,
      status,
      adminUrl: `https://admin.shopify.com/store/simulation/products/${id.split("/").pop() ?? ""}`,
      storefrontUrl: undefined,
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
