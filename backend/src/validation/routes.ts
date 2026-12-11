import type { FastifyInstance, FastifyReply } from "fastify";
import { ActionTokenError, type Action } from "../auth/actionToken.js";
import { escapeHtml } from "../listing/listing.js";
import type { ActionOutcome, ValidationService } from "./service.js";

interface PageLink {
  label: string;
  url: string;
}

interface Page {
  title: string;
  message: string;
  tone: "ok" | "warn" | "error";
  /** Formulaire de confirmation (POST) vers cette adresse. */
  confirm?: { label: string; action: string } | undefined;
  links?: PageLink[];
}

const TONES = { ok: "#38b764", warn: "#ffcd75", error: "#b13e53" } as const;

export function renderPage(page: Page): string {
  const links = (page.links ?? [])
    .map(
      (link) =>
        `<p><a href="${escapeHtml(link.url)}" style="color:#73eff7">${escapeHtml(link.label)}</a></p>`,
    )
    .join("");
  const confirm = page.confirm
    ? `<form method="post" action="${escapeHtml(page.confirm.action)}">` +
      `<button type="submit" style="font:inherit;font-weight:bold;padding:14px 18px;min-height:48px;` +
      `background:${TONES[page.tone]};color:#1a1c2c;border:3px solid #f4f4f4;cursor:pointer">` +
      `${escapeHtml(page.confirm.label)}</button></form>`
    : "";
  return [
    "<!doctype html>",
    `<html lang="fr"><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta name="robots" content="noindex">`,
    `<title>${escapeHtml(page.title)}</title></head>`,
    `<body style="margin:0;padding:24px;background:#1a1c2c;color:#f4f4f4;font-family:'Courier New',Courier,monospace;font-size:16px;line-height:1.5">`,
    `<main style="max-width:560px;margin:0 auto;padding:20px;border:4px solid ${TONES[page.tone]}">`,
    `<h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(page.title)}</h1>`,
    `<p>${escapeHtml(page.message)}</p>`,
    confirm,
    links,
    `</main></body></html>`,
  ].join("\n");
}

function send(reply: FastifyReply, status: number, page: Page): FastifyReply {
  return reply
    .code(status)
    .header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer")
    .type("text/html; charset=utf-8")
    .send(renderPage(page));
}

function tokenOf(query: unknown): string {
  const token = (query as { token?: unknown } | null)?.token;
  return typeof token === "string" ? token : "";
}

function tokenErrorPage(error: ActionTokenError): Page {
  return error.reason === "expired"
    ? {
        title: "Lien expiré",
        message:
          "Ce lien n'est plus valable. Ouvrez le produit dans l'admin Shopify pour le publier ou l'archiver.",
        tone: "warn",
      }
    : {
        title: "Lien invalide",
        message: "Ce lien n'est pas reconnu.",
        tone: "error",
      };
}

const MISSING: Page = {
  title: "Produit introuvable",
  message: "Ce produit n'existe plus dans Shopify.",
  tone: "warn",
};

function outcomePage(outcome: ActionOutcome): Page {
  if (outcome.kind === "missing") return MISSING;
  const { product } = outcome;
  const links: PageLink[] = [
    { label: "Ouvrir dans l'admin Shopify", url: product.adminUrl },
  ];
  if (outcome.kind === "noop") {
    return {
      title: "Rien à faire",
      message: outcome.reason,
      tone: "warn",
      links,
    };
  }
  if (outcome.action === "publish") {
    if (product.storefrontUrl) {
      links.unshift({
        label: "Voir la fiche en ligne",
        url: product.storefrontUrl,
      });
    }
    return {
      title: "Produit publié",
      message: `« ${product.title} » est maintenant en ligne.`,
      tone: "ok",
      links,
    };
  }
  return {
    title: "Brouillon archivé",
    message: `« ${product.title} » a été archivé et ne sera pas mis en vente.`,
    tone: "ok",
    links,
  };
}

const CONFIRMATIONS: Record<
  "publish" | "reject",
  { title: string; label: string }
> = {
  publish: { title: "Publier ce produit ?", label: "Confirmer la publication" },
  reject: { title: "Archiver ce brouillon ?", label: "Confirmer l'archivage" },
};

/**
 * Liens d'action de l'e-mail. Publier et rejeter passent par une page de confirmation : le GET ne
 * modifie rien, car les messageries et antivirus ouvrent les liens d'un e-mail pour les analyser.
 */
export function registerValidationRoutes(
  app: FastifyInstance,
  service: ValidationService,
): void {
  // Formulaire de confirmation sans champ : le corps est ignoré.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_request, _body, done) => done(null, {}),
  );

  const guarded = async (
    reply: FastifyReply,
    token: string,
    action: Action,
    handler: (
      claims: ReturnType<ValidationService["verify"]>,
    ) => Promise<FastifyReply>,
  ): Promise<FastifyReply> => {
    let claims;
    try {
      claims = service.verify(token, action);
    } catch (error) {
      if (error instanceof ActionTokenError) {
        return send(
          reply,
          error.reason === "expired" ? 410 : 401,
          tokenErrorPage(error),
        );
      }
      throw error;
    }
    try {
      return await handler(claims);
    } catch (error) {
      reply.log.error(error);
      return send(reply, 502, {
        title: "Action impossible",
        message:
          "Shopify n'a pas pu traiter la demande. Réessayez dans quelques minutes.",
        tone: "error",
      });
    }
  };

  app.get("/actions/edit", (request, reply) =>
    guarded(reply, tokenOf(request.query), "edit", async (claims) => {
      const outcome = await service.execute(claims);
      if (outcome.kind === "missing") return send(reply, 404, MISSING);
      return reply.redirect(outcome.product.adminUrl);
    }),
  );

  for (const action of ["publish", "reject"] as const) {
    app.get(`/actions/${action}`, (request, reply) => {
      const token = tokenOf(request.query);
      return guarded(reply, token, action, async (claims) => {
        const product = await service.find(claims.productId);
        if (!product) return send(reply, 404, MISSING);
        return send(reply, 200, {
          title: CONFIRMATIONS[action].title,
          message: `« ${product.title} » (statut actuel : ${product.status}).`,
          tone: action === "publish" ? "ok" : "error",
          confirm: {
            label: CONFIRMATIONS[action].label,
            // Relatif à la page : reste valable derrière un proxy avec préfixe de chemin.
            action: `?token=${encodeURIComponent(token)}`,
          },
          links: [
            { label: "Ouvrir dans l'admin Shopify", url: product.adminUrl },
          ],
        });
      });
    });

    app.post(`/actions/${action}`, (request, reply) =>
      guarded(reply, tokenOf(request.query), action, async (claims) => {
        const outcome = await service.execute(claims);
        return send(
          reply,
          outcome.kind === "missing" ? 404 : 200,
          outcomePage(outcome),
        );
      }),
    );
  }
}
