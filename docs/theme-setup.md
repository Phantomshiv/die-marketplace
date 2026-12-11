# Thème DIE. — Configuration et limites de livraison

## Prévisualiser sans accès externe

Node 22 ou supérieur. Depuis `theme-tools/`, exécuter `npm ci`, puis `npm run dev`. Port 9292 (variable `PORT` disponible). Les templates de `shopify-theme/` sont rendus directement avec LiquidJS ; seuls les tags Shopify de formulaire, pagination et section sont adaptés. Ce n’est pas un second frontend. Aucun backend ni secret n’est nécessaire.

Le bandeau de démonstration, les pages explicatives et le checkout simulé signalent les données fictives. Le panier est isolé par cookie de session HttpOnly et SameSite=Strict ; il est perdu au redémarrage du serveur. La mémoire est limitée aux 500 dernières sessions de démo ; une session plus ancienne peut donc perdre son panier. Aucun e-mail n’est envoyé. Ne pas fournir de données personnelles dans le formulaire de démo. Les images de démonstration ne représentent pas un stock réel et ne doivent pas servir à vendre les objets.

## Prévisualiser dans Shopify sans publier

1. Utiliser une boutique de développement et des produits de test (stock suivi, quantité 1, poursuite des ventes hors stock désactivée).
2. Depuis `theme-tools/`, lancer `npx shopify theme dev --path ../shopify-theme --store NOM.myshopify.com`. L’authentification Shopify s’ouvre avec les droits du collaborateur. Cette commande n’a pas été exécutée ici faute d’accès à une boutique.
3. Pour téléverser un thème de revue : `npx shopify theme push --path ../shopify-theme --store NOM.myshopify.com --unpublished`. Ne pas publier sans validation. Le dépôt est un monorepo : l’intégration GitHub Shopify ne peut pas prendre ce sous-dossier comme racine ; utiliser CLI ou une branche de distribution dédiée.
4. Dans l’éditeur, configurer l’enseigne, les couleurs, le menu, les liens des rayons, les collections mises en avant et une photo éditoriale. Les illustrations de figurines incluses sont éditoriales, pas une promesse de stock.
5. Dans Pages, créer « Notre histoire » (identifiant `notre-histoire`) et lui affecter le modèle `page.notre-histoire` ; le récit est fourni par le thème, donc le champ Contenu peut rester vide. Créer aussi `faq` et `contact`, puis affecter le modèle `page.contact` au contact. Les liens du menu principal peuvent être remplacés dans le réglage de l’en-tête.

L’étagère d’accueil trie les produits chargés par date de publication décroissante. Pour un catalogue de plus de 50 pièces, sélectionner une collection « Nouveautés » dont l’ordre Shopify est « plus récents » : Liquid ne charge par défaut que les 50 premiers produits d’une collection.

## Filtres et recherche

Installer/configurer l’application gratuite **Shopify Search & Discovery**, puis activer les filtres : type de produit, plateforme, époque, état, prix et disponibilité. Le thème rend `collection.filters` sans liste codée en dur. Les tris viennent de `collection.sort_options`. La recherche prédictive appelle `/search/suggest.json`, puis le formulaire normal prend le relais avec `type=product`. Champs : titre, vendeur, SKU, type et tags. Enrichir les tags/titres avec la plateforme si elle n’y figure pas : l’API prédictive ne cherche pas un metafield arbitraire.

Créer les définitions de metafields nécessaires et les rendre disponibles au storefront. Un filtre n’apparaît que si Shopify l’expose, et les collections au-delà de la limite Shopify de 5 000 produits n’exposent pas de filtres. Utiliser les collections de catégories pour garder des rayons utiles.

## Contrat avec le backend existant

Le backend actuel publie `custom.*`, pas `retro.*`, et son échelle comporte cinq valeurs. Le thème privilégie les champs de la spécification, avec un repli explicite sur le backend existant :

| Affichage | Spécification prioritaire | Repli backend |
| --- | --- | --- |
| État | `retro.etat_grade` | `custom.condition` |
| Justification | `retro.etat_justification` | liste des défauts |
| Défauts | `retro.defauts` (liste JSON) | `custom.defects` (liste) |
| Année | `retro.annee` | `custom.year` |
| Faction | — | `custom.faction` |
| Propriétaire | — | `custom.owner` (lien vers sa collection `collection.collectionneur`) |
| Rareté | — | `custom.rarity_score` (0 à 100) |
| Fourchette marché | `retro.prix_marche_bas`, `retro.prix_marche_haut` | `custom.market_comps.value.low/high` |
| Échantillon/date | `retro.nb_comparables`, `retro.date_estimation` | `custom.market_comps.value.sample_size/estimated_at` |
| Boîte/notice | — | `custom.has_box`, `custom.has_manual` |

`NEW/NEUF/SEALED → Neuf`, `MINT → Comme neuf`, `NEAR_MINT → Très bon état`, `GOOD → Bon état`, `FAIR/POOR → État d’usage`, `HS/FOR_PARTS → Pour pièces`. Le thème peut représenter les six niveaux, mais **le backend n’émet actuellement ni Neuf ni HS**. Les valeurs absentes restent « Non renseigné », sans expertise inventée. MINT n’est jamais considéré automatiquement comme neuf dans le JSON-LD.

Les prix des metafields sont exprimés en unités de devise (euros), ceux de Shopify en centimes. Une fourchette n’est affichée qu’avec des bornes et un nombre de comparables positif. Les liens de sources ne sont rendus que pour des URL HTTPS. Le champ `drive_folder_id` n’est jamais lu ni affiché. L’IA n’est pas présentée comme une certification ni comme une validation humaine garantie.

## Avant toute ouverture commerciale

- Remplacer les illustrations par les photos de l’objet exact et des textes alternatifs descriptifs. Vérifier les stocks uniques et le refus de survente.
- Configurer les zones, transporteurs, tarifs, taxes et paiements de test. Le thème ne promet aucun délai ni tarif par défaut et indique que les frais sont présentés avant paiement.
- Remplir/faire valider les politiques Shopify : mentions légales, CGV occasion, rétractation et formulaire, retours, livraison, confidentialité/cookies. Les politiques effectivement renseignées apparaissent dans le pied de page ; cette PR n’invente ni identité de société ni texte juridique final.
- Configurer le consentement et les réglages de confidentialité natifs Shopify. Aucun traceur ou son tiers ajouté par ce thème. Vérifier les apps ajoutées séparément.
- Vérifier sur boutique réelle le parcours checkout, les variantes/stock, les metafields et les filtres. Le webhook de vente et l’ingestion restent du ressort du backend.
- Exécuter Lighthouse sur l’URL Shopify de prévisualisation avec les vrais médias. Les seuils du cahier des charges ne sont **pas certifiés** par le serveur de démonstration. Theme Check et les tests locaux ne remplacent pas ce contrôle.

## QA et CI

`npm run check` exécute Shopify Theme Check avec le niveau d’échec `error`. `npm test` vérifie les pages Liquid réellement rendues, les paramètres de filtres et de tri, les cas de recherche, les stocks uniques, le panier et l’absence de vrai checkout. La CI s’exécute indépendamment du backend ; aucune clé Shopify requise.

Les sprites sont des SVG originaux en pixel art ; l’animation décorative est masquée aux lecteurs d’écran et arrêtée avec `prefers-reduced-motion`. Les dialogues natifs piègent le focus ; le tiroir de filtres dispose d’un cycle clavier, Échap et retour au déclencheur. Aucun avis, note client ou rabais fictif n’est affiché.

## Univers G.I. Joe et collections de propriétaire

La boutique ne vend que des figurines G.I. Joe. Deux familles de collections Shopify, créées par le backend :

- **Factions** (G.I. Joe, Cobra, Tiger Force…) : rayons classiques, modèle `collection`.
- **Collections de propriétaire** (« Collection de Mathieu ») : modèle `collection.collectionneur`, qui ajoute la section `collector-overview` au-dessus de la grille.

La vue d’ensemble est calculée par le thème sur les pièces **actuellement en vente** de la collection (jusqu’à 250) : valeur totale et moyenne, nombre de figurines, rareté moyenne (`custom.rarity_score`), qualité moyenne et répartition par état (`custom.condition`), factions représentées (`custom.faction`), pièce la plus cotée et la plus rare. Une pièce vendue sort de la collection (règle de stock côté backend). Avec des filtres actifs, les chiffres portent sur la sélection filtrée.

La page `/collections` (`list-collections`) et l’accueil listent les collections de propriétaire, reconnues à leur modèle `collectionneur`.
