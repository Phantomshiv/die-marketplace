import { z } from "zod";

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

const configSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  PUBLIC_BASE_URL: z.url().default("http://localhost:3000"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),

  SHOPIFY_STORE_DOMAIN: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i,
      "doit être de la forme xxx.myshopify.com",
    ),
  SHOPIFY_CLIENT_ID: z.string().trim().min(1),
  SHOPIFY_CLIENT_SECRET: z.string().trim().min(1),
  SHOPIFY_API_VERSION: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/)
    .default("2026-10"),
  SHOPIFY_LOCATION_ID: optionalString,
  SHOPIFY_PUBLICATION_ID: optionalString,

  GOOGLE_CLIENT_ID: z.string().trim().min(1),
  GOOGLE_CLIENT_SECRET: z.string().trim().min(1),
  GOOGLE_REFRESH_TOKEN: z.string().trim().min(1),
  DRIVE_INBOX_FOLDER_ID: z.string().trim().min(1),
  DRIVE_PROCESSED_FOLDER_ID: optionalString,
  DRIVE_ERRORS_FOLDER_ID: optionalString,
  DRIVE_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(120),
  DRIVE_SETTLE_SECONDS: z.coerce.number().int().min(0).default(60),
  DRIVE_WATCHER_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),

  GMAIL_SENDER: z.email(),
  ADMIN_EMAIL: z.email(),

  LLM_PROVIDER: z.enum(["openai", "anthropic", "gemini"]).default("openai"),
  OPENAI_API_KEY: optionalString,
  ANTHROPIC_API_KEY: optionalString,
  GEMINI_API_KEY: optionalString,
  GEMINI_ENDPOINT: z.enum(["ai-studio", "vertex"]).default("ai-studio"),
  LLM_MODEL: optionalString,
  /** Modèle d'image Gemini du personnage détouré (bandeau des collections) ; `off` le désactive. Demande GEMINI_API_KEY. */
  HERO_IMAGE_MODEL: optionalString,

  EBAY_CLIENT_ID: optionalString,
  EBAY_CLIENT_SECRET: optionalString,
  EBAY_MARKETPLACE_ID: z.string().trim().default("EBAY_FR"),
  SERPAPI_API_KEY: optionalString,
  PRICING_CURRENCY: z.string().trim().length(3).default("EUR"),

  JWT_SECRET: z.string().min(32, "au moins 32 caractères"),
  JWT_TTL_HOURS: z.coerce.number().int().positive().default(72),
});

export type AppConfig = z.infer<typeof configSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuration invalide :\n- ${issues.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

function isSet(value: string | undefined): boolean {
  return Boolean(value?.trim());
}

/**
 * Règles portant sur plusieurs variables. Elles lisent l'environnement brut pour être
 * rapportées même quand d'autres variables sont invalides.
 */
function crossFieldIssues(env: Record<string, string | undefined>): string[] {
  const issues: string[] = [];

  const provider = env.LLM_PROVIDER?.trim() || "openai";
  const llmKeys: Record<string, string> = {
    openai: "OPENAI_API_KEY",
    anthropic: "ANTHROPIC_API_KEY",
    gemini: "GEMINI_API_KEY",
  };
  const llmKey = llmKeys[provider];
  if (llmKey && !isSet(env[llmKey])) {
    issues.push(`${llmKey} : requis quand LLM_PROVIDER=${provider}`);
  }

  const hasEbayId = isSet(env.EBAY_CLIENT_ID);
  if (hasEbayId !== isSet(env.EBAY_CLIENT_SECRET)) {
    issues.push(
      "EBAY_CLIENT_SECRET : EBAY_CLIENT_ID et EBAY_CLIENT_SECRET vont ensemble",
    );
  }
  if (!hasEbayId && !isSet(env.SERPAPI_API_KEY)) {
    issues.push(
      "SERPAPI_API_KEY : au moins une source de prix est requise (eBay ou SerpApi)",
    );
  }

  return issues;
}

/** Valide les variables d'environnement ; les valeurs ne sont jamais incluses dans l'erreur. */
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): AppConfig {
  const result = configSchema.safeParse(env);
  const issues = [
    ...(result.success
      ? []
      : result.error.issues.map(
          (issue) => `${issue.path.join(".")} : ${issue.message}`,
        )),
    ...crossFieldIssues(env),
  ];
  if (!result.success || issues.length > 0) {
    throw new ConfigError(issues);
  }
  return result.data;
}
