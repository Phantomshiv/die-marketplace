import { requestJson, type FetchLike } from "../http/retry.js";

export interface AccessTokenProvider {
  getAccessToken(): Promise<string>;
}

export interface GoogleAuthOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
  now?: () => number;
}

/** Échange le refresh token contre un access token, mis en cache jusqu'à 1 min avant expiration. */
export class GoogleAuth implements AccessTokenProvider {
  private cached: { token: string; expiresAt: number } | undefined;
  private pending: Promise<string> | undefined;

  constructor(private readonly options: GoogleAuthOptions) {}

  async getAccessToken(): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    if (this.cached && this.cached.expiresAt - 60_000 > now)
      return this.cached.token;
    this.pending ??= this.refresh().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async refresh(): Promise<string> {
    const { clientId, clientSecret, refreshToken, fetchImpl } = this.options;
    const body = await requestJson<{
      access_token: string;
      expires_in: number;
    }>(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
        }),
      },
      { service: "Google OAuth", ...(fetchImpl ? { fetchImpl } : {}) },
    );
    this.cached = {
      token: body.access_token,
      expiresAt: (this.options.now ?? Date.now)() + body.expires_in * 1000,
    };
    return body.access_token;
  }
}
