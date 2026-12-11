# Configuration

Toutes les variables sont listées dans [`.env.example`](../.env.example). Le backend refuse de démarrer si une variable requise manque, et indique lesquelles.

## Accès à fournir

| Service | Variables | Où l'obtenir |
| --- | --- | --- |
| Shopify | `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | Dev Dashboard Shopify > app > Settings. L'app doit être installée sur la boutique. |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | Google Cloud Console > APIs & Services > Credentials (client OAuth « Web »), APIs Drive et Gmail activées |
| Google Drive | `DRIVE_INBOX_FOLDER_ID`, `DRIVE_PROCESSED_FOLDER_ID`, `DRIVE_ERRORS_FOLDER_ID` | Partie après `/folders/` dans l'URL de chaque dossier |
| Gmail | `GMAIL_SENDER`, `ADMIN_EMAIL` | Adresse d'envoi (celle du compte OAuth) et adresse qui valide les fiches |
| LLM Vision | `LLM_PROVIDER` + `OPENAI_API_KEY` ou `ANTHROPIC_API_KEY` | platform.openai.com ou console.anthropic.com |
| eBay | `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | developer.ebay.com > Application Keys (Production) |
| SerpApi | `SERPAPI_API_KEY` | serpapi.com > Dashboard |
| Liens e-mail | `JWT_SECRET` | `openssl rand -hex 32` |

Au moins une source de prix est requise (eBay ou SerpApi). Les ventes terminées eBay passent par SerpApi : l'API Browse d'eBay ne renvoie que les annonces actives.

## Scopes requis

**Shopify (Admin API)** : `write_products`, `read_products`, `write_files`, `read_files`, `write_themes`, `read_themes`.

**Google OAuth** :

- `https://www.googleapis.com/auth/drive` (lecture et déplacement des fichiers)
- `https://www.googleapis.com/auth/gmail.send`

## Règles

- Aucune clé dans le code ni dans git : `.env` est ignoré.
- En CI et en production, les valeurs viennent des secrets de la plateforme (GitHub Actions, Render, Railway…).
