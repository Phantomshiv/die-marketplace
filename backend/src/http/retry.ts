export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly service: string,
    body: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(`${service} a répondu ${status} : ${body.slice(0, 300)}`);
    this.name = "HttpError";
  }
}

export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Remplace `isRetryable` pour décider si une erreur mérite une nouvelle tentative. */
  shouldRetry?: (error: unknown) => boolean;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Erreurs réseau, 408, 429 et 5xx : une nouvelle tentative peut réussir. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof HttpError) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }
  return (
    error instanceof TypeError ||
    (error instanceof Error && error.name === "TimeoutError")
  );
}

/** Backoff exponentiel avec jitter ; un `Retry-After` du serveur est respecté. */
export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    retries = 4,
    baseDelayMs = 500,
    maxDelayMs = 30_000,
    sleep = defaultSleep,
    random = Math.random,
    shouldRetry = isRetryable,
  } = options;

  for (let attempt = 0; ; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      if (attempt >= retries || !shouldRetry(error)) throw error;
      const backoff =
        Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) * (0.5 + random() / 2);
      const retryAfter =
        error instanceof HttpError ? error.retryAfterSeconds : undefined;
      await sleep(
        retryAfter !== undefined
          ? Math.min(maxDelayMs, retryAfter * 1000)
          : backoff,
      );
    }
  }
}

export type FetchLike = typeof fetch;

export interface RequestOptions extends RetryOptions {
  service: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

function retryAfterSeconds(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(header);
  return Number.isNaN(date)
    ? undefined
    : Math.max(0, (date - Date.now()) / 1000);
}

/** `fetch` avec timeout, retries et erreur typée sur statut non 2xx. */
export async function request(
  url: string,
  init: RequestInit,
  options: RequestOptions,
): Promise<Response> {
  const { service, fetchImpl = fetch, timeoutMs = 60_000, ...retry } = options;
  return withRetry(async () => {
    const response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new HttpError(
        response.status,
        service,
        await response.text().catch(() => ""),
        retryAfterSeconds(response),
      );
    }
    return response;
  }, retry);
}

export async function requestJson<T>(
  url: string,
  init: RequestInit,
  options: RequestOptions,
): Promise<T> {
  const response = await request(url, init, options);
  return (await response.json()) as T;
}
