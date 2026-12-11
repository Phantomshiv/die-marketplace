import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

const validEnv = {
  SHOPIFY_STORE_DOMAIN: "demo-shop.myshopify.com",
  SHOPIFY_CLIENT_ID: "client-id",
  SHOPIFY_CLIENT_SECRET: "client-secret",
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  GOOGLE_REFRESH_TOKEN: "refresh",
  DRIVE_INBOX_FOLDER_ID: "inbox",
  DRIVE_PROCESSED_FOLDER_ID: "processed",
  DRIVE_ERRORS_FOLDER_ID: "errors",
  GMAIL_SENDER: "shop@example.com",
  ADMIN_EMAIL: "admin@example.com",
  OPENAI_API_KEY: "sk-test",
  SERPAPI_API_KEY: "serp",
  JWT_SECRET: "x".repeat(32),
};

function issuesOf(env: Record<string, string | undefined>): string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.issues;
    throw error;
  }
  return [];
}

describe("loadConfig", () => {
  it("applique les valeurs par défaut", () => {
    const config = loadConfig(validEnv);
    expect(config.PORT).toBe(3000);
    expect(config.LLM_PROVIDER).toBe("openai");
    expect(config.DRIVE_POLL_INTERVAL_SECONDS).toBe(120);
    expect(config.PRICING_CURRENCY).toBe("EUR");
  });

  it("convertit les nombres et traite les chaînes vides comme absentes", () => {
    const config = loadConfig({
      ...validEnv,
      PORT: "8080",
      EBAY_CLIENT_ID: "",
      LLM_MODEL: " ",
    });
    expect(config.PORT).toBe(8080);
    expect(config.EBAY_CLIENT_ID).toBeUndefined();
    expect(config.LLM_MODEL).toBeUndefined();
  });

  it("liste toutes les variables manquantes", () => {
    const issues = issuesOf({});
    expect(issues.some((i) => i.startsWith("SHOPIFY_STORE_DOMAIN"))).toBe(true);
    expect(issues.some((i) => i.startsWith("JWT_SECRET"))).toBe(true);
    expect(issues.some((i) => i.startsWith("GOOGLE_REFRESH_TOKEN"))).toBe(true);
    expect(issues.some((i) => i.startsWith("OPENAI_API_KEY"))).toBe(true);
    expect(issues.some((i) => i.startsWith("SERPAPI_API_KEY"))).toBe(true);
  });

  it("refuse un domaine Shopify qui n'est pas en .myshopify.com", () => {
    expect(
      issuesOf({
        ...validEnv,
        SHOPIFY_STORE_DOMAIN: "https://shop.example.com",
      }),
    ).toHaveLength(1);
  });

  it("exige la clé du fournisseur LLM sélectionné", () => {
    const issues = issuesOf({ ...validEnv, LLM_PROVIDER: "anthropic" });
    expect(issues).toEqual([
      "ANTHROPIC_API_KEY : requis quand LLM_PROVIDER=anthropic",
    ]);
  });

  it("exige au moins une source de prix et une paire eBay complète", () => {
    expect(issuesOf({ ...validEnv, SERPAPI_API_KEY: undefined })).toHaveLength(
      1,
    );
    expect(issuesOf({ ...validEnv, EBAY_CLIENT_ID: "id" })).toHaveLength(1);
  });

  it("n'expose jamais la valeur d'un secret dans l'erreur", () => {
    const issues = issuesOf({ ...validEnv, JWT_SECRET: "trop-court-secret" });
    expect(issues.join(" ")).not.toContain("trop-court-secret");
  });
});
