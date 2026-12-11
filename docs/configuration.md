# Configuration

Toutes les variables sont listées dans [`.env.example`](../.env.example). Le backend refuse de démarrer si une variable requise manque, et indique lesquelles.

## Accès à fournir

| Service | Variables | Où l'obtenir |
| --- | --- | --- |
| Shopify | `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | Dev Dashboard Shopify > app > Settings. L'app doit être installée sur la boutique. |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | Google Cloud Console > APIs & Services > Credentials (client OAuth « Ordinateur de bureau »), APIs Drive et Gmail activées. Refresh token : voir ci-dessous. |
| Google Drive | `DRIVE_INBOX_FOLDER_ID` | Partie après `/folders/` dans l'URL du dossier où les photos sont déposées. `DRIVE_PROCESSED_FOLDER_ID` et `DRIVE_ERRORS_FOLDER_ID` sont optionnels : par défaut, les sous-dossiers `Marketplace_Traites` et `Marketplace_Erreurs` sont créés dans l'Inbox. |
| Gmail | `GMAIL_SENDER`, `ADMIN_EMAIL` | Adresse d'envoi (celle du compte OAuth) et adresse qui valide les fiches |
| LLM Vision | `LLM_PROVIDER` + `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` ou `GEMINI_API_KEY` | platform.openai.com, console.anthropic.com ou aistudio.google.com. Avec une clé Vertex AI (mode express, restreinte à « Agent Platform API »), ajouter `GEMINI_ENDPOINT=vertex`. |
| eBay | `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | developer.ebay.com > Application Keys (Production) |
| SerpApi | `SERPAPI_API_KEY` | serpapi.com > Dashboard |
| Liens e-mail | `JWT_SECRET`, `PUBLIC_BASE_URL` | `openssl rand -hex 32` ; adresse publique du backend, que le navigateur de l'administrateur doit pouvoir joindre |

Au moins une source de prix est requise (eBay ou SerpApi). Ni SerpApi ni l'API Browse d'eBay ne renvoient les ventes terminées : les comparables sont des annonces en cours.

## Scopes requis

**Shopify (Admin API)** : `write_products`, `read_products`, `write_files`, `read_files`, `write_themes`, `read_themes`, `write_inventory`, `read_inventory`, `read_locations` (stock de chaque pièce unique à 1), `write_publications`, `read_publications` (mise en ligne sur le canal Boutique en ligne à la validation).

**Google OAuth** :

- `https://www.googleapis.com/auth/drive` (lecture et déplacement des fichiers)
- `https://www.googleapis.com/auth/gmail.send`

## Obtenir le refresh token Google

1. Dans Google Cloud Console > Audience, ajouter le compte Gmail comme utilisateur test, ou publier l'application (en mode Test, le refresh token expire au bout de 7 jours).
2. Renseigner `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans `backend/.env`.
3. `npm run google:auth` affiche un lien d'autorisation : l'ouvrir et accepter les deux accès.
4. Le navigateur arrive sur `http://localhost/?code=...` (page en erreur, c'est normal). Copier cette URL et lancer `npm run google:auth -- "<URL>"` : la commande affiche la ligne `GOOGLE_REFRESH_TOKEN=...` à reporter dans `.env`.

## Tester sans toucher à la production

`npm run test:pipeline` exécute le pipeline complet sur des services simulés en mémoire (Drive, Vision, prix, Shopify, Gmail) : aucun appel réseau, aucune clé. Il va jusqu'à l'e-mail de validation et suit le lien « Publier ». Sans argument, il traite un dossier d'exemple ; `npm run test:pipeline -- chemin/vers/photo.jpg` (ou un dossier de photos) simule le dépôt de vos propres fichiers.

`npm run preview` sert l'e-mail de validation et ses pages d'action sur `http://localhost:3100`, sur services simulés : rien n'est envoyé ni publié. `npm run preview -- photo.jpg` y affiche votre photo.

## Règles

- Aucune clé dans le code ni dans git : `.env` est ignoré.
- En CI et en production, les valeurs viennent des secrets de la plateforme (GitHub Actions, Render, Railway…).
