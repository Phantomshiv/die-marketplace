# Décisions par défaut

Choix pris sans validation explicite pour ne pas bloquer le projet. Chacun peut être changé ; la colonne « Pour changer » indique comment.

| Sujet | Décision | Pour changer |
| --- | --- | --- |
| Dossier Drive fourni | C'est l'Inbox : les photos y sont déposées directement | `DRIVE_INBOX_FOLDER_ID` |
| Dossiers Traités et Erreurs | Sous-dossiers `Marketplace_Traites` et `Marketplace_Erreurs` de l'Inbox, créés automatiquement | `DRIVE_PROCESSED_FOLDER_ID`, `DRIVE_ERRORS_FOLDER_ID` |
| Expéditeur des e-mails | `nizar.chaouch@gmail.com` | `GMAIL_SENDER` |
| Administrateur qui valide | `nizar.chaouch@gmail.com` | `ADMIN_EMAIL` |
| Validation entre phases | Une PR par phase, fusionnée dès que la CI et la Devin Review sont propres | Sur demande |
| Metafields | Namespace `custom.*` et 5 états `MINT`, `NEAR_MINT`, `GOOD`, `FAIR`, `POOR`, comme dans le cahier des charges ; champs ajoutés pour la fiche produit (défauts, année, boîte, notice, complet, édition spéciale) | `backend/src/shopify/draftCreator.ts` |
| Sources de prix | SerpApi (annonces en cours eBay, Etsy, Leboncoin) et API Browse eBay. Écart avec le cahier des charges : SerpApi ne fournit plus les ventes eBay terminées, l'estimation repose donc sur des prix demandés | Ajouter une `PriceSource` dans `backend/src/pricing/sources.ts` |
| Décote sur prix demandés | 10 % retirés du prix suggéré quand l'estimation repose sur des annonces en cours (décision de Nizar) | `ASKING_PRICE_DISCOUNT` dans `backend/src/pricing/engine.ts` |
| Coefficients d'état | `MINT` +20 %, `NEAR_MINT` +10 %, `GOOD` 0 %, `FAIR` -30 %, `POOR` -60 % | `CONDITION_COEFFICIENTS` dans `backend/src/pricing/engine.ts` |
| Comparables de prix | Uniquement la même figurine : même personnage, même version, même conditionnement (scellé / en boîte / loose). Pièces, accessoires, véhicules, lots et autres personnages écartés ; tri fait par le LLM sur les titres, avec vérification du nom du personnage par le code | `backend/src/pricing/judge.ts` |
| Prix de référence | onestopjoeshop.com, marchand spécialisé dont Nizar a validé les prix, est combiné aux places de marché : il pèse deux tiers quand les deux concordent ; si les places de marché s'en écartent du simple au double ou manquent, deux prix de référence suffisent à chiffrer seuls ; un seul prix de référence contredit par le marché retire le prix. Pas de décote sur les prix de référence. Prix en dollars convertis au cours BCE du jour | `REFERENCE_WEIGHT`, `MAX_REFERENCE_GAP`, `MIN_REFERENCES` dans `backend/src/pricing/engine.ts` |
| Prix saisi trop bas | Publication refusée quand le prix de la fiche est inférieur à la moitié du prix suggéré à sa création (décision prise par défaut, réversible) | `MIN_PRICE_RATIO` dans `backend/src/validation/service.ts` |
| Moins de 3 comparables valides | Faible confiance : brouillon sans prix (0, tag `Prix à vérifier`), publication refusée tant que le prix n'est pas saisi | `MIN_COMPARABLES` |
| Stock | Pièce unique : quantité 1, survente interdite | `backend/src/shopify/draftCreator.ts` |
| Base de données | Aucune : l'état vit dans Drive (emplacement du dépôt) et Shopify (tag `drive-<id>` sur le produit) | - |
| Identifiant unique du SKU | 4 caractères dérivés de l'ID Drive (pas de compteur, qui exigerait une base) | `uniqueId` dans `backend/src/sku/sku.ts` |
| Modèle LLM par défaut | `gpt-4o` (OpenAI), `claude-sonnet-4-5` (Anthropic) ou `gemini-3.5-flash` (Gemini) | `LLM_MODEL` |
| Personnage du bandeau | À la création de la fiche, Gemini redessine le personnage de la première photo sur fond uni ; le fond est rendu transparent et l'image est rangée dans le metafield `custom.hero`. Un échec ne bloque pas la fiche : le thème montre alors la photo. Actif dès que `GEMINI_API_KEY` est renseignée, quel que soit `LLM_PROVIDER` | `HERO_IMAGE_MODEL`, `backend/src/hero/artist.ts` |
| Fournisseur Vision | Gemini accepté en plus d'OpenAI et Anthropic, avec une clé AI Studio ou une clé Vertex AI en mode express | `LLM_PROVIDER`, `GEMINI_ENDPOINT` |
| Liens de l'e-mail | Publier et rejeter ouvrent une page de confirmation ; l'action part au clic sur le bouton. Les messageries et antivirus ouvrent les liens d'un e-mail pour les analyser, un lien qui publie dès son ouverture publierait sans vous | `backend/src/validation/routes.ts` |
| Usage unique des liens | Pas de liste de jetons consommés (pas de base) : le statut Shopify fait foi, un lien ne fait plus rien dès que le produit n'est plus un brouillon | - |
| Rejet | Le brouillon est archivé dans Shopify (`ARCHIVED`), pas supprimé ; les photos restent dans `Marketplace_Traites` | `archive` dans `backend/src/shopify/publisher.ts` |
| Publication | Le produit est publié sur le canal « Boutique en ligne » puis passé en `ACTIVE` | `SHOPIFY_PUBLICATION_ID` |
| Durée des liens | 72 h | `JWT_TTL_HOURS` |
| Périmètre | G.I. Joe uniquement : figurines, véhicules entiers et playsets entiers (décision de Nizar) ; tout autre objet, et toute pièce détachée seule, part en Erreurs sans brouillon. Un véhicule ou un playset n'est chiffré que sur des véhicules et playsets entiers, une figurine que sur des figurines | `est_gi_joe` et `type_objet` dans `backend/src/vision/prompt.ts`, `sameKind` dans `backend/src/pricing/judge.ts` |
| Rayons | Une collection Shopify par faction ou sous-équipe G.I. Joe, 15 au total | `CATEGORIES` dans `backend/src/domain.ts` |
| Collection d'un propriétaire | Désignée par un dossier Drive `Collection - <Nom>` ; ne montre que les figurines actuellement en vente : publiées et en stock, une pièce vendue en sort (décision de Nizar) | `collectionOwner` dans `backend/src/drive/watcher.ts` |
