import { randomBytes } from "node:crypto";
import type { AccessTokenProvider } from "../google/auth.js";
import { request, type FetchLike } from "../http/retry.js";

export interface InlineImage {
  /** Référencée dans le HTML par `cid:<contentId>`. */
  contentId: string;
  filename: string;
  mimeType: string;
  data: Buffer;
}

export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  inlineImages?: InlineImage[];
}

export interface Mailer {
  send(message: EmailMessage): Promise<void>;
}

function base64Lines(data: Buffer): string {
  return (data.toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");
}

/** En-tête encodé (RFC 2047) quand il contient autre chose que de l'ASCII. */
function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ");
  return /^[\x20-\x7e]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function assertAddress(value: string): string {
  if (!/^[^\s<>,;]+@[^\s<>,;]+$/.test(value))
    throw new Error("Adresse e-mail invalide.");
  return value;
}

function textPart(
  boundary: string,
  subtype: "plain" | "html",
  content: string,
): string[] {
  return [
    `--${boundary}`,
    `Content-Type: text/${subtype}; charset=UTF-8`,
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(Buffer.from(content, "utf8")),
  ];
}

/** Message MIME : texte + HTML en alternative, images intégrées (`multipart/related`). */
export function buildMimeMessage(
  message: EmailMessage,
  boundaryId: string = randomBytes(12).toString("hex"),
): string {
  const related = `rel_${boundaryId}`;
  const alternative = `alt_${boundaryId}`;
  const lines = [
    `From: ${assertAddress(message.from)}`,
    `To: ${assertAddress(message.to)}`,
    `Subject: ${encodeHeader(message.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; boundary="${related}"`,
    "",
    `--${related}`,
    `Content-Type: multipart/alternative; boundary="${alternative}"`,
    "",
    ...textPart(alternative, "plain", message.text),
    ...textPart(alternative, "html", message.html),
    `--${alternative}--`,
  ];
  for (const image of message.inlineImages ?? []) {
    const filename = image.filename.replace(/[^\w.-]/g, "_");
    lines.push(
      `--${related}`,
      `Content-Type: ${image.mimeType}; name="${filename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-ID: <${image.contentId}>`,
      `Content-Disposition: inline; filename="${filename}"`,
      "",
      base64Lines(image.data),
    );
  }
  lines.push(`--${related}--`, "");
  return lines.join("\r\n");
}

export interface GmailMailerOptions {
  fetchImpl?: FetchLike | undefined;
}

/** Envoi par l'API Gmail (`users.messages.send`) avec le compte OAuth. */
export class GmailMailer implements Mailer {
  constructor(
    private readonly auth: AccessTokenProvider,
    private readonly options: GmailMailerOptions = {},
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const { fetchImpl } = this.options;
    await request(
      "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await this.auth.getAccessToken()}`,
          "Content-Type": "message/rfc822",
        },
        body: buildMimeMessage(message),
      },
      // Pas de nouvelle tentative : un envoi dont la réponse s'est perdue serait doublé.
      { service: "Gmail", retries: 0, ...(fetchImpl ? { fetchImpl } : {}) },
    );
  }
}
