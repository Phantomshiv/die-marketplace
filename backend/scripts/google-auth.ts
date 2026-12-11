/**
 * Obtention du refresh token Google (Drive + Gmail), à faire une seule fois.
 *   1. `npm run google:auth`                  -> affiche le lien d'autorisation
 *   2. `npm run google:auth -- "<URL ou code>"` -> échange le code et affiche le refresh token
 * Lit GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans l'environnement ou dans `.env`.
 */
import "dotenv/config";

const REDIRECT_URI = "http://localhost";
const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/gmail.send",
];

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} est requis.`);
  return value;
}

async function main(): Promise<void> {
  const clientId = required("GOOGLE_CLIENT_ID");
  const input = process.argv[2];

  if (!input) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      scope: SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent",
    });
    console.log("Ouvrez ce lien, acceptez, puis relancez la commande avec l'URL d'arrivée :\n");
    console.log(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
    return;
  }

  const code = input.includes("code=") ? new URL(input).searchParams.get("code") : input;
  if (!code) throw new Error("Aucun code d'autorisation dans l'URL fournie.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: required("GOOGLE_CLIENT_SECRET"),
      redirect_uri: REDIRECT_URI,
    }),
  });
  const body = (await response.json()) as {
    refresh_token?: string;
    scope?: string;
    error_description?: string;
  };
  if (!response.ok || !body.refresh_token) {
    throw new Error(`Échange refusé par Google : ${body.error_description ?? response.status}`);
  }
  console.log(`Scopes accordés : ${body.scope ?? "?"}`);
  console.log(`GOOGLE_REFRESH_TOKEN=${body.refresh_token}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
