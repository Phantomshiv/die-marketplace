import {
  ACTIONS,
  ActionTokenError,
  signActionToken,
  verifyActionToken,
  type Action,
  type ActionClaims,
} from "../auth/actionToken.js";
import type { PipelineResult, ProductImage } from "../domain.js";
import type { Mailer } from "../mail/gmail.js";
import type { ProductPublisher, ProductSummary } from "../shopify/publisher.js";
import { buildValidationEmail, type ActionLinks } from "./email.js";

export interface ValidationOptions {
  jwtSecret: string;
  ttlHours: number;
  /** Adresse publique du backend, base des liens de l'e-mail. */
  publicBaseUrl: string;
  sender: string;
  adminEmail: string;
  now?: () => Date;
}

/** En dessous de cette part du prix suggéré, la publication est refusée : sans doute une erreur de saisie. */
export const MIN_PRICE_RATIO = 0.5;

export type ActionOutcome =
  | { kind: "done"; action: Action; product: ProductSummary }
  /** L'action demandée n'a plus de sens : produit déjà publié, déjà archivé... */
  | { kind: "noop"; action: Action; product: ProductSummary; reason: string }
  | { kind: "missing"; action: Action };

export class ValidationService {
  constructor(
    private readonly mailer: Mailer,
    private readonly publisher: ProductPublisher,
    private readonly options: ValidationOptions,
  ) {}

  private now(): Date {
    return (this.options.now ?? (() => new Date()))();
  }

  buildLinks(productId: string): ActionLinks {
    const { jwtSecret, ttlHours, publicBaseUrl } = this.options;
    const base = publicBaseUrl.replace(/\/+$/, "");
    const link = (action: Action) => {
      const token = signActionToken(
        { productId, action },
        jwtSecret,
        ttlHours * 3600,
        this.now(),
      );
      return `${base}/actions/${action}?token=${token}`;
    };
    return Object.fromEntries(
      ACTIONS.map((action) => [action, link(action)]),
    ) as ActionLinks;
  }

  /** Envoie l'e-mail de validation d'un brouillon qui vient d'être créé. */
  async notifyDraft(
    result: PipelineResult,
    images: ProductImage[],
  ): Promise<void> {
    await this.mailer.send(
      buildValidationEmail({
        from: this.options.sender,
        to: this.options.adminEmail,
        result,
        links: this.buildLinks(result.product.id),
        mainImage: images[0],
        ttlHours: this.options.ttlHours,
      }),
    );
  }

  /** Vérifie le jeton et qu'il a bien été émis pour cette action. */
  verify(token: string, action: Action): ActionClaims {
    const claims = verifyActionToken(token, this.options.jwtSecret, this.now());
    if (claims.action !== action) throw new ActionTokenError("invalid");
    return claims;
  }

  find(productId: string): Promise<ProductSummary | undefined> {
    return this.publisher.find(productId);
  }

  /**
   * Exécute l'action. L'état Shopify fait foi : un lien cliqué deux fois, ou après une décision
   * contraire, ne fait rien.
   */
  async execute(claims: ActionClaims): Promise<ActionOutcome> {
    const { action, productId } = claims;
    const product = await this.publisher.find(productId);
    if (!product) return { kind: "missing", action };
    if (action === "edit") return { kind: "done", action, product };
    if (product.status !== "DRAFT") {
      const reasons: Record<string, string> = {
        ACTIVE: "Ce produit est déjà en ligne.",
        ARCHIVED: "Ce produit a déjà été archivé.",
      };
      return {
        kind: "noop",
        action,
        product,
        reason:
          reasons[product.status] ?? "Ce produit n'est plus un brouillon.",
      };
    }
    if (action === "publish" && !(product.price > 0)) {
      return {
        kind: "noop",
        action,
        product,
        reason:
          "Cette fiche n'a pas de prix : trop peu de comparables fiables ont été trouvés. Saisissez un prix dans l'admin Shopify, puis publiez.",
      };
    }
    if (
      action === "publish" &&
      product.suggestedPrice !== undefined &&
      product.price < product.suggestedPrice * MIN_PRICE_RATIO
    ) {
      return {
        kind: "noop",
        action,
        product,
        reason:
          `Le prix de cette fiche (${product.price}) est inférieur à la moitié du prix estimé (${product.suggestedPrice}). ` +
          "Corrigez-le dans l'admin Shopify, puis publiez.",
      };
    }
    const updated =
      action === "publish"
        ? await this.publisher.publish(productId)
        : await this.publisher.archive(productId);
    return { kind: "done", action, product: updated };
  }
}
