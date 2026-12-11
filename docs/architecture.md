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
    X[SerpApi : annonces eBay, Etsy, Leboncoin]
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
| Surveillance Drive | Scrutation périodique du contenu de l'Inbox (`files.list`) | Les webhooks Drive expirent et exigent un domaine vérifié. Un élément traité quitte l'Inbox, la scrutation est donc idempotente sans base de données |
| Authentification Google | OAuth 2.0 avec refresh token | Un compte de service ne peut pas envoyer de mail depuis une adresse Gmail personnelle |
| Liens d'action e-mail | JWT HS256 à durée limitée, lié à un produit et à une action | Validation sans session ni mot de passe |

## Modules du backend

| Module | Rôle | Phase |
| --- | --- | --- |
| `config` | Validation des variables d'environnement | 1 |
| `drive` | Détection des nouveaux dossiers ou images, téléchargement, déplacement vers Traités ou Erreurs | 2 |
| `vision` | Identification de l'objet et de son état, sortie JSON validée | 2 |
| `pricing` | Collecte des comparables, filtrage des valeurs aberrantes, bas / médian / haut, coefficient d'état | 2 |
| `sku` | SKU déterministe `[CAT]-[ANNEE]-[CODE_NOM]-[ETAT]-[ID]` | 2 |
| `listing` | Titre, description HTML (transparence état et prix), tags | 2 |
| `pipeline` | Enchaînement des étapes, archivage Traités / Erreurs, scrutation | 2 |
| `shopify` | Création du produit `DRAFT`, médias, metafields `custom.*` | 2 |
| `mail` | Envoi par l'API Gmail (message MIME, photo intégrée) | 3 |
| `auth` | Signature et vérification des jetons d'action | 3 |
| `validation` | E-mail HTML de validation, endpoints `/actions/*`, publication ou archivage | 3 |
| `http/retry` | Retries avec backoff exponentiel et respect des rate limits | 2 |

## Convention Google Drive

- Un sous-dossier de l'Inbox = un produit (plusieurs photos).
- Une image seule à la racine de l'Inbox = un produit à photo unique.
- Un dossier nommé `Collection - <Nom>` (par exemple `Collection - Mathieu`) regroupe les figurines d'un propriétaire : chaque sous-dossier ou image seule qu'il contient est un produit rattaché à ce propriétaire. Le dossier de collection reste dans l'Inbox pour les dépôts suivants.
- Succès : déplacement vers `Marketplace_Traites`.
- Échec : déplacement vers `Marketplace_Erreurs` avec un fichier `.txt` de log (étape en échec et message). Redéposer l'élément dans l'Inbox relance le traitement.
- `Marketplace_Traites` et `Marketplace_Erreurs` sont des sous-dossiers de l'Inbox, créés au premier passage.
- Un dépôt n'est traité qu'après `DRIVE_SETTLE_SECONDS` sans modification, pour ne pas saisir un envoi en cours.
- Formats d'image acceptés : JPEG, PNG, WebP, GIF (10 photos au plus par produit). Un dépôt sans image exploitable (HEIC par exemple) part en Erreurs.

## Pricing

1. La Vision décrit la cible : personnage, version, année, sous-équipe, conditionnement (`SCELLE` = MOC / MISB, `BOITE` = ouverte avec carte ou boîte, `LOOSE`), complétude, état, et une requête de marché.
2. Sources interrogées en parallèle : annonces eBay en cours (SerpApi), annonces actives Etsy / Leboncoin (SerpApi, Google Shopping), annonces eBay actives (API Browse). SerpApi a retiré son filtre des ventes eBay terminées : aucune source actuelle ne fournit de ventes conclues, les prix sont des prix demandés. Une source en panne n'arrête pas les autres.
3. Tri des comparables (`pricing/judge.ts`). Une annonce n'est retenue que si son titre nomme le personnage et si le LLM, annonce par annonce, confirme : une seule figurine entière (ni pièce, ni accessoire, ni véhicule, ni lot), même personnage, même version, même conditionnement, et pas d'exemplaire cassé ou incomplet pour une figurine saine. Une annonce douteuse ou non jugée est écartée. S'il reste moins de 3 annonces, une requête plus large (`GI Joe <personnage> <année>`) est tentée, avec le même tri.
4. Si une source fournit des ventes conclues (`kind: "sold"`), elles priment ; les annonces actives ne complètent l'échantillon que s'il y a moins de 5 ventes. Moins de 3 comparables valides : **faible confiance**, aucun prix. Le brouillon est créé à 0 avec le tag `Prix à vérifier` et `custom.price_confidence = low`, l'e-mail le signale, et la publication est refusée tant qu'un prix n'a pas été saisi dans l'admin.
5. Valeurs aberrantes écartées par la règle de Tukey (1,5 x écart interquartile), puis prix bas, médian et haut.
6. Prix suggéré = médian x coefficient d'état : `MINT` 1,2 ; `NEAR_MINT` 1,1 ; `GOOD` 1 ; `FAIR` 0,7 ; `POOR` 0,4. Si l'échantillon contient des prix demandés (annonces en cours), une décote de 10 % s'applique en plus.
7. Les 3 comparables les plus proches de la médiane sont conservés comme références.

## Idempotence et reprise

Chaque brouillon porte un tag `drive-<identifiant Drive du dépôt>`. Avant de créer un brouillon, le backend cherche ce tag dans Shopify et réutilise le produit existant, même si une nouvelle analyse a changé l'état ou l'année (donc le SKU). Un arrêt entre la création du brouillon et l'archivage Drive, ou un dépôt remis dans l'Inbox, ne crée donc pas de doublon.

La création du produit n'est jamais rejouée après un timeout ou une erreur serveur de Shopify (elle a pu aboutir) : l'élément part en Erreurs et le redéposer retrouve le brouillon par son tag.

Les prix ne sont pas convertis : une source de prix ou une boutique dans une autre devise que `PRICING_CURRENCY` est refusée avec un message explicite. Seule exception : onestopjoeshop.com, en dollars, converti au cours BCE du jour (frankfurter.dev) ; si le cours est indisponible, cette source est ignorée et les autres continuent.

Chaque produit est une pièce unique : stock suivi, quantité 1, survente interdite.

## Validation humaine

À chaque brouillon créé, l'administrateur reçoit un e-mail avec la photo principale, le diagnostic IA, le prix suggéré, les 3 comparables et trois liens signés :

| Lien | Effet |
| --- | --- |
| `GET /actions/publish?token=` | Page de confirmation ; le bouton envoie un `POST` qui publie le produit sur la Boutique en ligne et le passe en `ACTIVE` |
| `GET /actions/edit?token=` | Redirection vers la fiche du brouillon dans l'admin Shopify |
| `GET /actions/reject?token=` | Page de confirmation ; le bouton envoie un `POST` qui passe le brouillon en `ARCHIVED` |

Un `GET` ne modifie jamais rien : les messageries et antivirus ouvrent les liens d'un e-mail pour les analyser.

Chaque jeton (JWT HS256, `JWT_SECRET`) porte l'identifiant du produit, l'action et une expiration (`JWT_TTL_HOURS`, 72 h par défaut). Un jeton « rejeter » ne peut pas publier. Le statut Shopify fait foi : dès que le produit n'est plus un brouillon, les liens ne font plus rien.

Si l'e-mail ne part pas, l'élément va en Erreurs et son log donne le lien du brouillon dans l'admin Shopify.

## Metafields Shopify

| Clé | Type | Contenu |
| --- | --- | --- |
| `custom.condition` | `single_line_text_field` | `MINT`, `NEAR_MINT`, `GOOD`, `FAIR`, `POOR` |
| `custom.rarity_score` | `number_integer` | 0 à 100 |
| `custom.market_comps` | `json` | Prix bas / médian / haut et 3 URLs de comparables |
| `custom.ai_confidence` | `number_integer` | 0 à 100 |
| `custom.defects` | `list.single_line_text_field` | Défauts détectés |
| `custom.year` | `number_integer` | Année estimée (absent si inconnue) |
| `custom.has_box`, `custom.has_manual`, `custom.is_complete` | `boolean` | Boîte, notice, complet |
| `custom.special_edition` | `boolean` | Édition spéciale |

## Périmètre, factions et collections

La boutique ne vend que du G.I. Joe : figurines, véhicules entiers et playsets entiers (bases, porte-avions). Le modèle Vision renvoie `est_gi_joe` et `type_objet` (qui donne le type de produit Shopify) ; si `est_gi_joe` vaut `false` (autre objet, ou pièce détachée seule), aucun brouillon n'est créé et l'élément part dans `Marketplace_Erreurs` avec son log.

Deux regroupements distincts existent dans Shopify, tous deux des collections automatiques par tag, créées et publiées par le backend à la première figurine concernée :

| Regroupement | Tag sur le produit | Collection Shopify | Metafield |
| --- | --- | --- | --- |
| Faction ou sous-équipe (rayon) | le nom de la faction, ex. `Cobra` | `Cobra` | `custom.faction` |
| Propriétaire (collection d'une personne) | `Collectionneur: Mathieu` | `Collection de Mathieu`, modèle de thème `collection.collectionneur` | `custom.owner` |

Factions reconnues (`CATEGORIES` dans `backend/src/domain.ts`) : G.I. Joe, Cobra, Tiger Force, Python Patrol, Night Force, Dreadnoks, Iron Grenadiers, Slaughter's Marauders, Battleforce 2000, Sky Patrol, Eco-Warriors, Ninja Force, Star Brigade, Oktober Guard, Action Force. « Autre » sert de repli et n'a pas de rayon. `npm run shopify:collections` crée tous les rayons d'avance.

La vue d'ensemble d'une collection de propriétaire (nombre de pièces, valeur totale, rareté, qualité) est calculée par le thème à partir des produits de la collection : seules les figurines actuellement en vente y figurent (publiées et en stock ; une pièce vendue sort de la collection).
