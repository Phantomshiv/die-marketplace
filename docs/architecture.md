# Architecture

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph Google
    D[Drive /Marketplace_Inbox]
    G[Gmail]
  end
  subgraph Backend[Backend Node.js / TypeScript]
    W[Drive watcher] --> V[Vision IA]
    V --> P[Pricing engine]
    P --> S[SKU + fiche produit]
    S --> C[Shopify draft creator]
    C --> M[Mailer]
    A[Endpoints d'action JWT]
  end
  subgraph Marche[Sources de prix]
    E[eBay Browse API]
    X[SerpApi : ventes eBay, Etsy, Leboncoin]
  end
  D --> W
  P --> E
  P --> X
  C --> SH[(Shopify Admin GraphQL)]
  M --> G
  G -- clic admin --> A
  A --> SH
  SH --> T[Thème pixel art]
  W -- succès / échec --> D2[Drive /Marketplace_Traites ou /Marketplace_Erreurs]
```

## Choix de stack

| Sujet | Choix | Raison |
| --- | --- | --- |
| Langage backend | Node.js 22 + TypeScript strict | SDK officiels Google, OpenAI et Anthropic ; même écosystème que Shopify CLI |
| Serveur HTTP | Fastify | Léger, typé, validation de schéma intégrée |
| Validation | Zod | Configuration et sorties structurées du LLM validées par le même outil |
| Tests | Vitest | Rapide, ESM natif |
| Shopify | Admin API GraphQL, jeton obtenu par client credentials grant | Correspond à l'app Dev Dashboard (client ID + secret) ; jeton de 24 h renouvelé automatiquement |
| Surveillance Drive | Scrutation périodique (`changes.list` + page token) | Les webhooks Drive expirent et exigent un domaine vérifié ; la scrutation reste fiable sans infrastructure |
| Authentification Google | OAuth 2.0 avec refresh token | Un compte de service ne peut pas envoyer de mail depuis une adresse Gmail personnelle |
| Liens d'action e-mail | JWT HS256 à durée limitée, usage unique | Publication en 1 clic sans session |

## Modules du backend (prévus)

| Module | Rôle | Phase |
| --- | --- | --- |
| `config` | Validation des variables d'environnement | 1 |
| `drive` | Détection des nouveaux dossiers ou images, téléchargement, déplacement vers Traités ou Erreurs | 2 |
| `vision` | Identification de l'objet et de son état, sortie JSON validée | 2 |
| `pricing` | Collecte des comparables, filtrage des valeurs aberrantes, bas / médian / haut, coefficient d'état | 2 |
| `sku` | SKU déterministe `[CAT]-[ANNEE]-[CODE_NOM]-[ETAT]-[ID]` | 2 |
| `shopify` | Création du produit `DRAFT`, médias, metafields `custom.*` | 2 |
| `mail` | E-mail HTML de validation | 3 |
| `actions` | Endpoints publier / rejeter protégés par JWT | 3 |
| `http/retry` | Retries avec backoff exponentiel et respect des rate limits | 2 |

## Convention Google Drive

- Un sous-dossier de l'Inbox = un produit (plusieurs photos).
- Une image seule à la racine de l'Inbox = un produit à photo unique.
- Succès : déplacement vers `Marketplace_Traites`.
- Échec : déplacement vers `Marketplace_Erreurs` avec un fichier `.txt` de log.

## Metafields Shopify

| Clé | Type | Contenu |
| --- | --- | --- |
| `custom.condition` | `single_line_text_field` | `MINT`, `NEAR_MINT`, `GOOD`, `FAIR`, `POOR` |
| `custom.rarity_score` | `number_integer` | 0 à 100 |
| `custom.market_comps` | `json` | Prix bas / médian / haut et 3 URLs de comparables |
| `custom.ai_confidence` | `number_integer` | 0 à 100 |
