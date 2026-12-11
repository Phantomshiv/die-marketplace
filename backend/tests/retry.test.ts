import { describe, expect, it, vi } from "vitest";
import { HttpError, request, withRetry } from "../src/http/retry.js";

const noSleep = { sleep: async () => undefined, random: () => 1 };

describe("withRetry", () => {
  it("réessaie les erreurs 429 et 5xx puis réussit", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new HttpError(429, "test", ""))
      .mockRejectedValueOnce(new HttpError(503, "test", ""))
      .mockResolvedValue("ok");
    await expect(withRetry(operation, noSleep)).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("ne réessaie pas une erreur 4xx définitive", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new HttpError(400, "t", ""));
    await expect(withRetry(operation, noSleep)).rejects.toThrow(HttpError);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("abandonne après le nombre de tentatives prévu", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new HttpError(500, "t", ""));
    await expect(
      withRetry(operation, { ...noSleep, retries: 2 }),
    ).rejects.toThrow(HttpError);
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("double le délai à chaque tentative et respecte Retry-After", async () => {
    const delays: number[] = [];
    const sleep = async (ms: number) => void delays.push(ms);
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new HttpError(500, "t", ""))
      .mockRejectedValueOnce(new HttpError(500, "t", ""))
      .mockRejectedValueOnce(new HttpError(429, "t", "", 7))
      .mockResolvedValue("ok");
    await withRetry(operation, { sleep, random: () => 1, baseDelayMs: 100 });
    expect(delays).toEqual([100, 200, 7000]);
  });
});

describe("request", () => {
  it("transforme une réponse non 2xx en HttpError avec Retry-After", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("trop de requêtes", {
          status: 429,
          headers: { "retry-after": "3" },
        }),
    );
    const error = await request(
      "https://exemple.test",
      {},
      {
        service: "Exemple",
        fetchImpl,
        retries: 0,
      },
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 429, retryAfterSeconds: 3 });
  });
});
