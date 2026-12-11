# Plan de croissance de la marketplace GI JOE

But : maximiser le volume de ventes (GMV) et donc la commission de 10 %, dans tous les pays couverts par Shopify.

Les faits vérifiés sont sourcés. Ce qui n'est pas sourcé est une hypothèse à tester par une expérience mesurée.

## 1. Constat de départ

Le code actuel est une boutique à **un seul vendeur** : l'administrateur dépose des photos dans Drive, le backend estime le prix et crée un brouillon Shopify, puis l'administrateur valide (voir [architecture](architecture.md)).

La vision est une **marketplace** : n'importe quel collectionneur expose sa collection, voit sa valeur, reçoit des offres et vend au plus offrant ; nous prenons 10 %. Shopify ne fait pas cela nativement. Il manque trois briques avant le lancement :

| Brique | Pourquoi | Piste |
| --- | --- | --- |
| Comptes vendeurs | Chaque collectionneur gère ses fiches | App multi-vendeurs. Exemple : [Webkul MultiVendor Marketplace](https://apps.shopify.com/multi-vendor-marketplace), dès 30 $/mois (7 vendeurs actifs au plan Starter), commissions configurables, versements automatisés, modèle « Auction » ; note 4,7 sur 367 avis (décembre 2026) |
| Offres / enchères | « Vendre au plus offrant » | App d'offres ou d'enchères Shopify, ou module maison dans le backend |
| Reversement des fonds | Payer le vendeur moins 10 % | Selon l'app : versement automatisé (Stripe Connect, PayPal) ou manuel. À valider avant le lancement : obligations KYC et déclaration fiscale des revenus des vendeurs (DAC7 dans l'UE) |

Atout déjà construit : le **moteur de prix** (vision IA + ventes eBay réussies + annonces Etsy / Leboncoin). C'est exactement la promesse « voir le vrai prix de sa collection ». C'est notre principal levier d'acquisition (section 4).

## 2. Modèle économique

- Revenu = GMV x 10 %. Pour 10 000 € de commission par mois, il faut 100 000 € de ventes par mois.
- Le prix moyen d'une figurine vintage varie de quelques euros (loose, incomplète) à plusieurs milliers (carded, gradée). Les pièces chères font le revenu : une seule figurine à 1 500 € rapporte autant que 100 figurines à 15 €.
- Argument face à eBay, Whatnot ou les maisons d'enchères : commission de 10 % (à comparer aux frais réels des concurrents au lancement), et un public 100 % GI JOE.

Conséquence : viser en priorité les **vendeurs de pièces de valeur** (collections complètes, vintage 1982-1994 dit « ARAH », pièces carded ou gradées).

## 3. Monitoring via les API

### Indicateurs

| Niveau | Indicateur | Pourquoi |
| --- | --- | --- |
| Étoile polaire | GMV et commission encaissée (jour, semaine, mois) | Le revenu |
| Offre (vendeurs) | Vendeurs actifs, nouvelles fiches, valeur totale exposée | Sans stock, aucune vente |
| Liquidité | % des fiches recevant une offre sous 7 jours ; délai médian jusqu'à la vente ; taux offre acceptée -> paiement | Santé de la marketplace |
| Demande (acheteurs) | Sessions, sources de trafic, pays, taux de conversion, panier moyen | Efficacité marketing |
| Rétention | Acheteurs et vendeurs qui reviennent à 30 / 90 jours | Croissance durable |
| Garde-fous | Litiges, remboursements, fraudes, contrefaçons signalées | Confiance |

### Sources de données

| Source | Données | Accès |
| --- | --- | --- |
| Admin API GraphQL : [`shopifyqlQuery`](https://shopify.dev/docs/api/admin-graphql/latest/queries/shopifyqlQuery) | Ventes, commandes, clients, sessions en tableau (ex. `FROM sales SHOW total_sales TIMESERIES month SINCE -12m`) | Scope `read_reports` (à ajouter à l'app) et accès « Level 2 » aux données clients protégées |
| Admin API GraphQL : `orders`, `products` | Détail des ventes et du stock exposé | `read_orders`, `read_products` |
| Webhooks (`orders/create`, `orders/paid`, `products/create`) | Événements en temps réel | Abonnement depuis l'app |
| [Web Pixels API](https://shopify.dev/docs/api/web-pixels-api) | Entonnoir : page vue, ajout au panier, checkout | Pixel d'app ou pixel personnalisé |
| Google Analytics 4, Google Search Console | Sources de trafic, requêtes SEO | Comptes Google du propriétaire |
| App multi-vendeurs / offres | Offres faites, acceptées, vendeurs | API de l'app retenue |

Livrable proposé : un rapport quotidien automatique (e-mail ou Slack) avec les indicateurs ci-dessus et les variations, puis une boucle d'expériences (section 8).

## 4. Acquisition des vendeurs (priorité n°1)

Une marketplace vide ne vend rien : il faut d'abord du stock.

1. **Estimateur gratuit de collection.** Page « Combien vaut ta collection GI JOE ? » : photo -> identification et estimation par le moteur de prix existant -> « Mets-la en vente en 1 clic ». C'est l'aimant à vendeurs et à e-mails.
2. **Vendeurs fondateurs.** 0 % de commission pendant 3 mois pour les 50 à 100 premiers vendeurs, badge « Fondateur ». Coût faible, stock immédiat.
3. **Collections clés en main.** Démarcher les gros vendeurs eBay, Etsy et Leboncoin de GI JOE ; leur proposer d'importer leurs annonces (l'app Webkul annonce des connecteurs Etsy).
4. **Boutiques de jouets vintage et brocanteurs.** Dépôt-vente : ils fournissent le stock, nous les photos et la diffusion.
5. **Parrainage.** Un vendeur qui en amène un autre gagne une remise de commission.

## 5. Acquisition des acheteurs

| Canal | Action | Coût |
| --- | --- | --- |
| SEO programmatique | Une page par figurine (personnage, année, vague, version) avec historique et fourchette de prix : « valeur Snake Eyes 1982 », « prix Cobra Commander carded ». Données structurées `Product` / `Offer` | Faible, effet durable |
| International | Shopify Markets : prix en devise locale, pages en anglais, français, espagnol, allemand, portugais. Expédition et douane claires | Faible |
| Communautés | Participation (pas de spam) sur les forums [HissTank](https://www.hisstank.com/) (actualité quotidienne GI JOE Classified et Hasbro Pulse), YoJoe, Reddit r/gijoe, groupes Facebook et Discord de collectionneurs | Temps |
| Créateurs | YouTube / TikTok / Instagram de collectionneurs : unboxing, « j'ai fait estimer ma collection ». Affiliation via Shopify Collabs | Commission sur ventes |
| E-mail | Alertes « une figurine de ta liste de souhaits est en vente », « nouvelle offre », « prix de ta collection ce mois-ci » | Faible |
| Publicité payante | Meta et Google ciblés collectionneurs, reciblage des visiteurs de fiches. Seulement après preuve de conversion organique | Variable, à plafonner |

## 6. Campagnes marketing

| Moment | Campagne |
| --- | --- |
| Avant lancement | Liste d'attente + estimateur gratuit ; programme vendeurs fondateurs |
| Lancement | « La première marketplace 100 % GI JOE » ; 10 pièces phares mises en avant ; concours (une figurine rare à gagner contre une inscription) |
| Janvier 2027 | Hake's organise une [vente « G.I. Joe Exclusive Auction »](https://www.hakes.com/) du 3 au 19 janvier 2027 : contenu « ce que valent vraiment ces pièces », comparaison avec nos prix |
| 2027 | **45 ans de GI JOE « A Real American Hero »** (lancé en 1982) : campagne anniversaire toute l'année, une semaine thématique par vague 1982 à 1994 |
| Chaque sortie Hasbro | Les nouvelles figurines Classified et les exclusivités Hasbro Pulse (relayées par HissTank) relancent l'intérêt : pages « comparer avec le vintage » |
| Salons | New York Comic Con (octobre), CCXP au Brésil (décembre), conventions GI JOE : stand ou présence via des créateurs |
| Saisonnier | Black Friday / Noël côté acheteurs ; « vide-grenier de printemps » côté vendeurs |

## 7. Partenariats

| Partenaire | Valeur pour nous | Valeur pour eux |
| --- | --- | --- |
| Boutiques vintage / dépôts-vente | Stock | Vente en ligne mondiale sans effort |
| Services de grading (ex. AFA) | Confiance, pièces chères | Clients |
| Créateurs de contenu GI JOE | Audience | Affiliation |
| Forums et sites (HissTank, YoJoe) | Trafic qualifié | Sponsoring, données de prix |
| Transporteurs (Packlink, Sendcloud) | Tarifs négociés, étiquettes | Volume |
| Assureurs | « Assure ta collection à sa vraie valeur » à partir de l'estimation | Leads |
| Maisons d'enchères (Hake's…) | Image, pièces haut de gamme | Canal pour les pièces moyennes |

Hasbro : licence peu probable à ce stade ; ne pas en dépendre.

## 8. Leviers produit qui font vendre

- **Transparence du prix** sur chaque fiche : fourchette marché et comparables (déjà dans les metafields `custom.market_comps`).
- **Confiance** : vendeurs vérifiés, notes, paiement retenu jusqu'à réception, politique claire contre les reproductions (pièces « repro » fréquentes en vintage).
- **Offres** : suggestion d'un prix d'offre, contre-offre, expiration ; relance automatique des offres sans réponse.
- **Collection en ligne** : chaque collectionneur voit sa collection et sa valeur qui évolue, même sans vendre : raison de revenir chaque mois.

## 9. Risques

| Risque | Mesure |
| --- | --- |
| Marque : « G.I. JOE » appartient à Hasbro | Ne pas utiliser la marque dans le nom de la boutique, le domaine ou le logo ; usage descriptif seulement (« figurines GI JOE d'occasion ») |
| Paiements et fiscalité des vendeurs | Choisir l'app et le prestataire de paiement avant le lancement ; KYC des vendeurs ; DAC7 dans l'UE |
| Contrefaçons et fraudes | Vérification des vendeurs, signalement, retenue des fonds |
| Conditions Shopify | Vérifier que le modèle C2C retenu et l'app sont conformes |

## 10. Feuille de route 90 jours

| Semaines | Objectif | Indicateur |
| --- | --- | --- |
| 1-3 | Choisir et installer l'app multi-vendeurs + offres + paiements ; scope `read_reports` ; rapport quotidien | Rapport en place |
| 2-4 | Estimateur gratuit en ligne + liste d'attente | Inscrits, estimations |
| 3-6 | 50 vendeurs fondateurs, 1 000 fiches | Vendeurs, valeur exposée |
| 5-8 | Lancement public, communautés, créateurs | Sessions, première vente, GMV |
| 6-12 | SEO programmatique, e-mails d'alerte, campagne 45 ans | Trafic organique, taux de conversion, liquidité |

## 11. Premières expériences (une à la fois, mesurées)

| Hypothèse | Indicateur | Fenêtre |
| --- | --- | --- |
| L'estimateur gratuit convertit plus de visiteurs en vendeurs qu'un formulaire d'inscription | Inscriptions vendeur / visiteur | 2 semaines |
| Afficher la fourchette de prix marché sur la fiche augmente les offres | Offres / fiche vue | 2 semaines |
| Une offre suggérée (90 % du médian) augmente le taux d'acceptation | Offres acceptées / offres | 2 semaines |
| L'alerte « liste de souhaits » ramène des acheteurs | Ventes issues de l'e-mail | 4 semaines |
| 0 % de commission 3 mois accélère l'arrivée de vendeurs | Nouveaux vendeurs / semaine | 4 semaines |

## 12. Décisions à prendre par le propriétaire

1. App multi-vendeurs, offres et paiements (budget mensuel).
2. Nom et domaine de la boutique sans la marque Hasbro.
3. Offre « vendeurs fondateurs » (durée, nombre).
4. Budget publicitaire mensuel plafonné.
5. Canal et fréquence du rapport quotidien.
