import type { Action } from "../auth/actionToken.js";
import type { PipelineResult, ProductImage } from "../domain.js";
import {
  CONDITION_LABELS,
  escapeHtml,
  formatPrice,
} from "../listing/listing.js";
import type { EmailMessage, InlineImage } from "../mail/gmail.js";

export type ActionLinks = Record<Action, string>;

export interface ValidationEmailInput {
  from: string;
  to: string;
  result: PipelineResult;
  links: ActionLinks;
  mainImage?: ProductImage | undefined;
  ttlHours: number;
}

const MAIN_IMAGE_CID = "photo-principale";
// Au-delà, la photo est omise : Gmail limite la taille totale du message.
const MAX_INLINE_IMAGE_BYTES = 15 * 1024 * 1024;

const FONT = "font-family:'Courier New',Courier,monospace";

function button(
  label: string,
  url: string,
  background: string,
  color: string,
): string {
  return (
    `<tr><td style="padding:6px 0"><a href="${escapeHtml(url)}" ` +
    `style="display:block;padding:14px 18px;background:${background};color:${color};` +
    `border:3px solid #1a1c2c;${FONT};font-size:15px;font-weight:bold;text-align:center;` +
    `text-decoration:none">${escapeHtml(label)}</a></td></tr>`
  );
}

function row(label: string, value: string): string {
  return (
    `<tr><td style="padding:4px 12px 4px 0;color:#566c86;vertical-align:top">${escapeHtml(label)}</td>` +
    `<td style="padding:4px 0;color:#1a1c2c"><strong>${value}</strong></td></tr>`
  );
}

/** E-mail de validation : photo, diagnostic IA, prix et comparables, trois liens d'action. */
export function buildValidationEmail(
  input: ValidationEmailInput,
): EmailMessage {
  const { result, links, mainImage, ttlHours } = input;
  const { analysis, estimate, listing } = result;
  const { currency } = estimate;
  const price = (amount: number) => formatPrice(amount, currency);
  const suggested =
    estimate.suggestedPrice === null
      ? undefined
      : price(estimate.suggestedPrice);
  const reference = estimate.reference
    ? ` ; référence onestopjoeshop.com : ${price(estimate.reference.median)} sur ${estimate.reference.count} prix` +
      (estimate.reference.usedAlone
        ? ", seule retenue (places de marché absentes ou trop éloignées)"
        : "")
    : " ; aucun prix de référence onestopjoeshop.com";
  const market =
    `${estimate.sampleSize} comparable(s) valide(s) : même figurine, même version, même conditionnement` +
    reference +
    `${estimate.rejectedCount > 0 ? ` ; ${estimate.rejectedCount} annonce(s) écartée(s)` : ""}`;
  const lowConfidence =
    `Faible confiance : ${estimate.implausible ?? "trop peu d'annonces de la même figurine dans le même conditionnement."} ` +
    "Aucun prix n'est proposé : saisissez-le dans l'admin Shopify avant de publier.";
  const inline =
    mainImage && mainImage.data.byteLength <= MAX_INLINE_IMAGE_BYTES;
  const defects =
    analysis.defauts_detectes.length > 0
      ? analysis.defauts_detectes
      : ["Aucun défaut visible sur les photos"];
  const condition = `${CONDITION_LABELS[analysis.etat]} (${analysis.etat})`;
  const identity = [
    analysis.marque_licence,
    analysis.annee_estimee === null ? "" : String(analysis.annee_estimee),
    analysis.edition_speciale ? "édition spéciale" : "",
  ].filter(Boolean);

  const html = [
    "<!doctype html>",
    `<html lang="fr"><body style="margin:0;padding:16px;background:#f4f4f4;${FONT};font-size:14px;color:#1a1c2c">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:4px solid #1a1c2c">`,
    `<tr><td style="padding:14px 18px;background:#1a1c2c;color:#ffcd75;font-size:13px;letter-spacing:1px">NOUVEL OBJET À VALIDER</td></tr>`,
    `<tr><td style="padding:18px">`,
    `<h1 style="margin:0 0 4px;font-size:20px;line-height:1.3">${escapeHtml(listing.title)}</h1>`,
    `<p style="margin:0 0 14px;color:#566c86">${escapeHtml([analysis.nom_objet, ...identity].join(" · "))}</p>`,
    inline
      ? `<img src="cid:${MAIN_IMAGE_CID}" alt="${escapeHtml(listing.title)}" width="564" style="display:block;width:100%;max-width:564px;height:auto;border:3px solid #1a1c2c;margin:0 0 16px">`
      : "",
    `<h2 style="margin:0 0 6px;font-size:15px">Diagnostic IA</h2>`,
    `<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:0 0 6px">`,
    row("Objet", escapeHtml(analysis.nom_objet)),
    row("Faction", escapeHtml(analysis.categorie)),
    ...(listing.owner
      ? [row("Collection", escapeHtml(`Collection de ${listing.owner}`))]
      : []),
    row("État", escapeHtml(condition)),
    row("Confiance", `${analysis.score_confiance} %`),
    row("Rareté", `${analysis.score_rarete} / 100`),
    row("SKU", escapeHtml(listing.sku)),
    `</table>`,
    `<p style="margin:8px 0 4px;color:#566c86">Défauts détectés</p>`,
    `<ul style="margin:0 0 16px;padding-left:20px">${defects.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>`,
    `<h2 style="margin:0 0 6px;font-size:15px">Prix</h2>`,
    ...(suggested === undefined
      ? [
          `<p style="margin:0 0 4px;font-size:20px;color:#b13e53"><strong>Prix à définir</strong></p>`,
          `<p style="margin:0 0 8px;padding:10px;border:2px solid #b13e53;color:#1a1c2c">${escapeHtml(lowConfidence)}</p>`,
          `<p style="margin:0 0 8px;color:#566c86">${escapeHtml(market)}</p>`,
        ]
      : [
          `<p style="margin:0 0 4px;font-size:24px"><strong>${escapeHtml(suggested)}</strong> <span style="font-size:13px;color:#566c86">prix suggéré</span></p>`,
          `<p style="margin:0 0 8px;color:#566c86">Marché : bas ${escapeHtml(price(estimate.low))}, médian ${escapeHtml(price(estimate.median))}, haut ${escapeHtml(price(estimate.high))} ` +
            `(${escapeHtml(market)}, coefficient d'état ${estimate.conditionCoefficient}` +
            `${estimate.askingPriceDiscount > 0 ? `, décote de ${Math.round(estimate.askingPriceDiscount * 100)} % sur les prix demandés` : ""})</p>`,
        ]),
    `<ul style="margin:0 0 18px;padding-left:20px">`,
    ...estimate.references.map(
      (reference) =>
        `<li><a href="${escapeHtml(reference.url)}" style="color:#3b5dc9">${escapeHtml(reference.title)}</a> : ` +
        `${escapeHtml(price(reference.price))} (${escapeHtml(reference.source)}, ${reference.kind === "sold" ? "vendu" : "en vente"})</li>`,
    ),
    `</ul>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">`,
    // Sans prix, la publication est refusée tant qu'un prix n'a pas été saisi dans l'admin.
    button(
      suggested === undefined
        ? "Publier sur Shopify (après avoir saisi le prix)"
        : `Publier sur Shopify à ${suggested}`,
      links.publish,
      "#38b764",
      "#ffffff",
    ),
    button(
      "Ouvrir dans l'admin Shopify pour éditer",
      links.edit,
      "#ffcd75",
      "#1a1c2c",
    ),
    button("Archiver / Rejeter", links.reject, "#b13e53", "#ffffff"),
    `</table>`,
    result.product.warning
      ? `<p style="margin:16px 0 0;padding:10px;border:2px solid #b13e53">${escapeHtml(result.product.warning)}</p>`
      : "",
    `<p style="margin:16px 0 0;font-size:12px;color:#566c86">Le produit reste en brouillon tant que vous ne le publiez pas. ` +
      `Ces liens sont valables ${ttlHours} h ; une confirmation est demandée avant de publier ou d'archiver.</p>`,
    `</td></tr></table></body></html>`,
  ]
    .filter(Boolean)
    .join("\n");

  const text = [
    `Nouvel objet à valider : ${listing.title}`,
    "",
    `Objet : ${analysis.nom_objet} (${analysis.categorie})`,
    `État : ${condition}`,
    `Confiance : ${analysis.score_confiance} %, rareté : ${analysis.score_rarete} / 100`,
    `SKU : ${listing.sku}`,
    `Défauts : ${defects.join(" ; ")}`,
    "",
    ...(suggested === undefined
      ? [`Prix à définir. ${lowConfidence}`, market]
      : [
          `Prix suggéré : ${suggested}`,
          `Marché : bas ${price(estimate.low)}, médian ${price(estimate.median)}, haut ${price(estimate.high)} (${market})`,
        ]),
    ...estimate.references.map(
      (reference) => `- ${price(reference.price)} ${reference.url}`,
    ),
    "",
    ...(result.product.warning ? [result.product.warning, ""] : []),
    `${suggested === undefined ? "Publier (après avoir saisi le prix)" : "Publier au prix suggéré"} : ${links.publish}`,
    `Ouvrir dans l'admin Shopify : ${links.edit}`,
    `Archiver / Rejeter : ${links.reject}`,
    "",
    `Liens valables ${ttlHours} h.`,
  ].join("\n");

  const inlineImages: InlineImage[] = inline
    ? [
        {
          contentId: MAIN_IMAGE_CID,
          filename: mainImage.filename,
          mimeType: mainImage.mimeType,
          data: mainImage.data,
        },
      ]
    : [];

  return {
    from: input.from,
    to: input.to,
    subject: `[À valider] ${listing.title} - ${suggested}`,
    text,
    html,
    inlineImages,
  };
}
