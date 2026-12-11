import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import {
  ActionTokenError,
  signActionToken,
  verifyActionToken,
} from "../src/auth/actionToken.js";
import { buildListing } from "../src/listing/listing.js";
import { buildMimeMessage, GmailMailer } from "../src/mail/gmail.js";
import { computeEstimate } from "../src/pricing/engine.js";
import {
  FakeMailer,
  FakePublisher,
  SAMPLE_ANALYSIS,
  sampleComparables,
} from "../src/testing/fakes.js";
import { buildValidationEmail } from "../src/validation/email.js";
import { ValidationService } from "../src/validation/service.js";

const SECRET = "x".repeat(32);
const PRODUCT_ID = "gid://shopify/Product/42";
const NOW = new Date("2026-12-11T10:00:00Z");
const estimate = computeEstimate(
  sampleComparables().slice(0, 6),
  "NEAR_MINT",
  "EUR",
);
const listing = buildListing(
  SAMPLE_ANALYSIS,
  estimate,
  "JOE-1985-SNKEYESV2-NM-0A42",
);
const image = {
  filename: "face.png",
  mimeType: "image/png",
  data: Buffer.from("png"),
};
const result = {
  itemId: "drive-1",
  itemName: "item_001",
  analysis: SAMPLE_ANALYSIS,
  estimate,
  listing,
  product: {
    id: PRODUCT_ID,
    handle: "pokemon-rouge",
    adminUrl: "https://admin.shopify.com/store/simulation/products/42",
    created: true,
  },
};

function setup(now: () => Date = () => NOW) {
  const mailer = new FakeMailer();
  const publisher = new FakePublisher();
  publisher.add(PRODUCT_ID, listing.title);
  const service = new ValidationService(mailer, publisher, {
    jwtSecret: SECRET,
    ttlHours: 72,
    publicBaseUrl: "https://backend.test/",
    sender: "boutique@example.com",
    adminEmail: "admin@example.com",
    now,
  });
  const app = buildApp({ validation: service });
  const path = (action: "publish" | "edit" | "reject") =>
    service.buildLinks(PRODUCT_ID)[action].replace("https://backend.test", "");
  return { mailer, publisher, service, app, path };
}

describe("jetons d'action", () => {
  const token = signActionToken(
    { productId: PRODUCT_ID, action: "publish" },
    SECRET,
    3600,
    NOW,
  );

  it("restitue le produit et l'action d'un jeton valide", () => {
    expect(verifyActionToken(token, SECRET, NOW)).toEqual({
      productId: PRODUCT_ID,
      action: "publish",
    });
  });

  it("rejette un jeton expiré", () => {
    const later = new Date(NOW.getTime() + 3600_000);
    expect(() => verifyActionToken(token, SECRET, later)).toThrow(
      expect.objectContaining({ reason: "expired" }),
    );
  });

  it("rejette une signature faite avec un autre secret, un contenu modifié ou alg=none", () => {
    expect(() => verifyActionToken(token, `${SECRET}x`, NOW)).toThrow(
      ActionTokenError,
    );

    const [header, , signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({
        sub: "gid://shopify/Product/1",
        act: "publish",
        exp: 9_999_999_999,
      }),
    ).toString("base64url");
    expect(() =>
      verifyActionToken(`${header}.${forged}.${signature}`, SECRET, NOW),
    ).toThrow(ActionTokenError);

    const none = Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" }),
    ).toString("base64url");
    expect(() => verifyActionToken(`${none}.${forged}.`, SECRET, NOW)).toThrow(
      ActionTokenError,
    );
    expect(() => verifyActionToken("n'importe quoi", SECRET, NOW)).toThrow(
      ActionTokenError,
    );
  });
});

describe("e-mail de validation", () => {
  const links = {
    publish: "https://backend.test/actions/publish?token=a",
    edit: "https://backend.test/actions/edit?token=b",
    reject: "https://backend.test/actions/reject?token=c",
  };
  const email = buildValidationEmail({
    from: "boutique@example.com",
    to: "admin@example.com",
    result,
    links,
    mainImage: image,
    ttlHours: 72,
  });

  it("contient la photo, le diagnostic, le prix, les 3 comparables et les 3 actions", () => {
    expect(email.subject).toContain(listing.title);
    expect(email.html).toContain('src="cid:photo-principale"');
    expect(email.inlineImages).toHaveLength(1);
    expect(email.html).toContain("Snake Eyes (v2)");
    expect(email.html).toContain("NEAR_MINT");
    expect(email.html).toContain("92 %");
    expect(email.html).toContain("Légère usure de la peinture");
    expect(email.html).toContain("74,00");
    for (const reference of estimate.references)
      expect(email.html).toContain(reference.url);
    expect(estimate.references).toHaveLength(3);
    for (const link of Object.values(links)) {
      expect(email.html).toContain(link);
      expect(email.text).toContain(link);
    }
  });

  it("reprend l'avertissement d'un brouillon non rattaché au canal", () => {
    const warned = buildValidationEmail({
      from: "boutique@example.com",
      to: "admin@example.com",
      result: {
        ...result,
        product: { ...result.product, warning: "Canal non rattaché" },
      },
      links,
      mainImage: image,
      ttlHours: 72,
    });
    expect(warned.html).toContain("Canal non rattaché");
    expect(warned.text).toContain("Canal non rattaché");
    expect(email.html).not.toContain("border:2px solid #b13e53");
  });

  it("signale la faible confiance et ne propose aucun prix quand les comparables manquent", () => {
    const low = computeEstimate(
      sampleComparables().slice(0, 1),
      "NEAR_MINT",
      "EUR",
      12,
    );
    const flagged = buildValidationEmail({
      from: "boutique@example.com",
      to: "admin@example.com",
      result: {
        ...result,
        estimate: low,
        listing: buildListing(SAMPLE_ANALYSIS, low, "SKU"),
      },
      links,
      mainImage: image,
      ttlHours: 72,
    });
    for (const body of [flagged.html, flagged.text]) {
      expect(body).toContain("Prix à définir");
      expect(body).toContain("Faible confiance");
      expect(body).toContain("12 annonce(s) écartée(s)");
      expect(body).not.toContain("prix suggéré");
    }
    expect(buildListing(SAMPLE_ANALYSIS, low, "SKU").tags).toContain(
      "Prix à vérifier",
    );
    expect(
      buildListing(SAMPLE_ANALYSIS, low, "SKU").descriptionHtml,
    ).not.toContain("Notre estimation");
  });

  it("échappe le texte venu de l'analyse", () => {
    const hostile = buildValidationEmail({
      from: "boutique@example.com",
      to: "admin@example.com",
      result: {
        ...result,
        analysis: {
          ...SAMPLE_ANALYSIS,
          nom_objet: "<script>alert(1)</script>",
        },
      },
      links,
      ttlHours: 72,
    });
    expect(hostile.html).not.toContain("<script>");
    expect(hostile.html).not.toContain("cid:");
    expect(hostile.inlineImages).toEqual([]);
  });

  it("produit un message MIME avec sujet encodé et image intégrée", () => {
    const mime = buildMimeMessage(email, "test");
    expect(mime).toContain(
      "From: boutique@example.com\r\nTo: admin@example.com\r\n",
    );
    expect(mime).toMatch(/Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
    expect(mime).toContain(
      'Content-Type: multipart/related; boundary="rel_test"',
    );
    expect(mime).toContain("Content-ID: <photo-principale>");
    expect(mime).toContain(image.data.toString("base64"));
    expect(mime.endsWith("--rel_test--\r\n")).toBe(true);
    expect(() =>
      buildMimeMessage({ ...email, to: "a@b.c\r\nBcc: x@y.z" }),
    ).toThrow();
  });

  it("envoie le message par l'API Gmail", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const mailer = new GmailMailer(
      { getAccessToken: async () => "jeton-google" },
      {
        fetchImpl: async (input, init) => {
          calls.push({ url: String(input), init });
          return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
        },
      },
    );
    await mailer.send(email);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media",
    );
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer jeton-google");
    expect(headers["Content-Type"]).toBe("message/rfc822");
    expect(String(calls[0]?.init?.body)).toContain("To: admin@example.com");
  });
});

describe("endpoints d'action", () => {
  it("envoie l'e-mail avec trois liens signés", async () => {
    const { mailer, service, app } = setup();
    await service.notifyDraft(result, [image]);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.to).toBe("admin@example.com");
    expect(mailer.sent[0]?.html).toMatch(
      /https:\/\/backend\.test\/actions\/publish\?token=/,
    );
    await app.close();
  });

  it("n'écrit pas le jeton dans les logs de requête", async () => {
    const { service: validation, path } = setup();
    const lines: string[] = [];
    const app = buildApp({
      validation,
      logLevel: "info",
      logStream: { write: (line: string) => lines.push(line) },
    });
    await app.inject({ method: "GET", url: path("publish") });
    expect(lines.join("")).toContain("/actions/publish");
    expect(lines.join("")).not.toContain("token=");
    await app.close();
  });

  it("le GET demande confirmation sans rien modifier, le POST publie", async () => {
    const { publisher, app, path } = setup();
    const page = await app.inject({ method: "GET", url: path("publish") });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<form method="post" action="?token=');
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("DRAFT");

    const done = await app.inject({ method: "POST", url: path("publish") });
    expect(done.statusCode).toBe(200);
    expect(done.body).toContain("Produit publié");
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("ACTIVE");

    // Second clic, puis rejet après publication : sans effet.
    const again = await app.inject({ method: "POST", url: path("publish") });
    expect(again.body).toContain("déjà en ligne");
    const reject = await app.inject({ method: "POST", url: path("reject") });
    expect(reject.body).toContain("déjà en ligne");
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("ACTIVE");
    await app.close();
  });

  it("refuse de publier une fiche sans prix", async () => {
    const { publisher, app, path } = setup();
    publisher.add(PRODUCT_ID, listing.title, "DRAFT", 0);
    const refused = await app.inject({ method: "POST", url: path("publish") });
    expect(refused.body).toContain("n&#39;a pas de prix");
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("DRAFT");
    await app.close();
  });

  it("refuse de publier un prix inférieur à la moitié de l'estimation", async () => {
    const { publisher, app, path } = setup();
    publisher.add(PRODUCT_ID, listing.title, "DRAFT", 14).suggestedPrice = 600;
    const refused = await app.inject({ method: "POST", url: path("publish") });
    expect(refused.body).toContain(
      "inférieur à la moitié du prix estimé (600)",
    );
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("DRAFT");

    publisher.add(PRODUCT_ID, listing.title, "DRAFT", 300).suggestedPrice = 600;
    await app.inject({ method: "POST", url: path("publish") });
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("ACTIVE");
    await app.close();
  });

  it("archive le brouillon rejeté (formulaire HTML)", async () => {
    const { publisher, app, path } = setup();
    const done = await app.inject({
      method: "POST",
      url: path("reject"),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "",
    });
    expect(done.statusCode).toBe(200);
    expect(done.body).toContain("Brouillon archivé");
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("ARCHIVED");
    await app.close();
  });

  it("redirige vers l'admin Shopify pour éditer", async () => {
    const { app, path } = setup();
    const response = await app.inject({ method: "GET", url: path("edit") });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(
      "https://admin.shopify.com/store/simulation/products/42",
    );
    await app.close();
  });

  it("refuse un jeton absent, falsifié ou émis pour une autre action", async () => {
    const { publisher, app, path } = setup();
    const rejectToken = path("reject").split("token=")[1] ?? "";
    for (const url of [
      "/actions/publish",
      "/actions/publish?token=abc",
      `/actions/publish?token=${rejectToken}`,
      `${path("publish")}x`,
    ]) {
      const response = await app.inject({ method: "POST", url });
      expect(response.statusCode).toBe(401);
    }
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("DRAFT");
    await app.close();
  });

  it("refuse un lien expiré", async () => {
    let now = NOW;
    const { publisher, app, path } = setup(() => now);
    const url = path("publish");
    now = new Date(NOW.getTime() + 73 * 3600_000);
    const response = await app.inject({ method: "POST", url });
    expect(response.statusCode).toBe(410);
    expect(response.body).toContain("Lien expiré");
    expect(publisher.products.get(PRODUCT_ID)?.status).toBe("DRAFT");
    await app.close();
  });

  it("répond 404 si le produit n'existe plus", async () => {
    const { publisher, app, path } = setup();
    publisher.products.clear();
    const response = await app.inject({ method: "POST", url: path("publish") });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("n'expose aucun endpoint d'action sans service de validation", async () => {
    const app = buildApp();
    const response = await app.inject({
      method: "GET",
      url: "/actions/publish?token=x",
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });
});
