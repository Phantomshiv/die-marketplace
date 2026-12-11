import { z } from "zod";

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

const configSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    PUBLIC_BASE_URL: z.url().default("http://localhost:3000"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

    SHOPIFY_STORE_DOMAIN: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i, "doit être de la forme xxx.myshopify.com"),
    SHOPIFY_CLIENT_ID: z.string().trim().min(1),
    SHOPIFY_CLIENT_SECRET: z.string().trim().min(1),
    SHOPIFY_API_VERSION: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}$/)
      .default("2026-10"),

    GOOGLE_CLIENT_ID: z.string().trim().min(1),
    GOOGLE_CLIENT_SECRET: z.string().trim().min(1),
    GOOGLE_REFRESH_TOKEN: z.string().trim().min(1),
    DRIVE_INBOX_FOLDER_ID: z.string().trim().min(1),
    DRIVE_PROCESSED_FOLDER_ID: z.string().trim().min(1),
    DRIVE_ERRORS_FOLDER_ID: z.string().trim().min(1),
    DRIVE_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(120),

    GMAIL_SENDER: z.email(),
    ADMIN_EMAIL: z.email(),

    LLM_PROVIDER: z.enum(["openai", "anthropic"]).default("openai"),
    OPENAI_API_KEY: optionalString,
    ANTHROPIC_API_KEY: optionalString,
    LLM_MODEL: optionalString,

    EBAY_CLIENT_ID: optionalString,
    EBAY_CLIENT_SECRET: optionalString,
    EBAY_MARKETPLACE_ID: z.string().trim().default("EBAY_FR"),
    SERPAPI_API_KEY: optionalString,
    PRICING_CURRENCY: z.string().trim().length(3).default("EUR"),

    JWT_SECRET: z.string().min(32, "au moins 32 caractères"),
    JWT_TTL_HOURS: z.coerce.number().int().positive().default(72),
  })
  .superRefine((env, ctx) => {
    const keyName = env.LLM_PROVIDER === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY";
    if (!env[keyName]) {
      ctx.addIssue({
        code: "custom",
        path: [keyName],
        message: `requis quand LLM_PROVIDER=${env.LLM_PROVIDER}`,
      });
    }
    if (Boolean(env.EBAY_CLIENT_ID) !== Boolean(env.EBAY_CLIENT_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["EBAY_CLIENT_SECRET"],
        message: "EBAY_CLIENT_ID et EBAY_CLIENT_SECRET vont ensemble",
      });
    }
    if (!env.EBAY_CLIENT_ID && !env.SERPAPI_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["SERPAPI_API_KEY"],
        message: "au moins une source de prix est requise (eBay ou SerpApi)",
      });
    }
  });

export type AppConfig = z.infer<typeof configSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuration invalide :\n- ${issues.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

/** Valide les variables d'environnement ; les valeurs ne sont jamais incluses dans l'erreur. */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join(".")} : ${issue.message}`),
    );
  }
  return result.data;
}
