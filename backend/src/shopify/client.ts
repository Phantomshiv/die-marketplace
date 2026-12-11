import {
  HttpError,
  requestJson,
  withRetry,
  type FetchLike,
} from "../http/retry.js";

export interface ShopifyClientOptions {
  storeDomain: string;
  clientId: string;
  clientSecret: string;
  apiVersion: string;
  fetchImpl?: FetchLike | undefined;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class ShopifyGraphqlError extends Error {
  constructor(messages: string[]) {
    super(`Shopify GraphQL : ${messages.join(" ; ")}`);
    this.name = "ShopifyGraphqlError";
  }
}

export interface UserError {
  field?: string[] | null;
  message: string;
}

/** Lève une erreur lisible quand une mutation renvoie des `userErrors`. */
export function assertNoUserErrors(
  mutation: string,
  errors: UserError[] | undefined,
): void {
  if (errors && errors.length > 0) {
    throw new ShopifyGraphqlError(
      errors.map(
        (e) =>
          `${mutation}${e.field ? ` (${e.field.join(".")})` : ""} : ${e.message}`,
      ),
    );
  }
}

interface GraphqlResponse<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[];
}

export interface QueryOptions {
  /**
   * `false` : l'opération n'est relancée que si Shopify l'a refusée (429, THROTTLED). Après un
   * timeout ou un 5xx, elle a pu être exécutée et la rejouer créerait un doublon.
   */
  idempotent?: boolean;
}

export interface ShopifyGraphql {
  readonly storeDomain: string;
  query<T>(
    query: string,
    variables?: Record<string, unknown>,
    options?: QueryOptions,
  ): Promise<T>;
}

const isThrottled = (error: unknown): boolean =>
  error instanceof HttpError && error.status === 429;

/** Client Admin GraphQL : jeton obtenu par client credentials grant (24 h), renouvelé avant expiration. */
export class ShopifyClient implements ShopifyGraphql {
  private token: { value: string; expiresAt: number } | undefined;

  constructor(private readonly options: ShopifyClientOptions) {}

  get storeDomain(): string {
    return this.options.storeDomain;
  }

  private get requestOptions() {
    const { fetchImpl, sleep } = this.options;
    return {
      service: "Shopify",
      ...(fetchImpl ? { fetchImpl } : {}),
      ...(sleep ? { sleep } : {}),
    };
  }

  private async accessToken(): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    if (this.token && this.token.expiresAt - 5 * 60_000 > now)
      return this.token.value;
    const { storeDomain, clientId, clientSecret } = this.options;
    const body = await requestJson<{
      access_token: string;
      expires_in: number;
    }>(
      `https://${storeDomain}/admin/oauth/access_token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: clientId,
          client_secret: clientSecret,
        }),
      },
      this.requestOptions,
    );
    this.token = {
      value: body.access_token,
      expiresAt: now + body.expires_in * 1000,
    };
    return body.access_token;
  }

  async query<T>(
    query: string,
    variables: Record<string, unknown> = {},
    { idempotent = true }: QueryOptions = {},
  ): Promise<T> {
    const { storeDomain, apiVersion } = this.options;
    const retry = {
      ...this.requestOptions,
      ...(idempotent ? {} : { shouldRetry: isThrottled }),
    };
    // Le coût GraphQL dépassé arrive en HTTP 200 avec le code THROTTLED : on le convertit en 429.
    return withRetry(async () => {
      let body: GraphqlResponse<T>;
      try {
        body = await requestJson<GraphqlResponse<T>>(
          `https://${storeDomain}/admin/api/${apiVersion}/graphql.json`,
          {
            method: "POST",
            headers: {
              "X-Shopify-Access-Token": await this.accessToken(),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ query, variables }),
          },
          { ...this.requestOptions, retries: 0 },
        );
      } catch (error) {
        if (error instanceof HttpError && error.status === 401)
          this.token = undefined;
        throw error;
      }
      if (body.errors?.length) {
        if (body.errors.some((e) => e.extensions?.code === "THROTTLED")) {
          throw new HttpError(429, "Shopify", "THROTTLED");
        }
        throw new ShopifyGraphqlError(body.errors.map((e) => e.message));
      }
      if (!body.data) throw new ShopifyGraphqlError(["réponse sans données"]);
      return body.data;
    }, retry);
  }
}
