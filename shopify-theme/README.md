# DIE. — Seconde partie

Thème Shopify Online Store 2.0, sans application payante ni framework navigateur. Accueil éditorial, étagères, catalogue et filtres natifs, recherche prédictive, fiche d’expertise, photos avec zoom, tiroir panier, contact et page 404. Le design reprend la lisibilité éditoriale de Limited Run Games sans en copier les éléments graphiques.

## Essayer sans boutique Shopify

```sh
cd ../theme-tools
npm ci
npm run dev
# http://localhost:9292
```

La démo rend **ces mêmes fichiers Liquid, CSS et JavaScript**, avec LiquidJS et un adaptateur des objets Shopify. Les données, expertises et stocks sont fictifs, les photos illustratives ; aucun paiement et aucun e-mail réel. L’adaptateur n’est jamais déployé sur Shopify et n’est pas une émulation complète de sa plateforme.

```sh
cd ../theme-tools
npm run check  # Shopify Theme Check
npm test      # intégration du rendu, filtres, recherche et stock de la démo
```

## Installer sur Shopify

Voir [le guide de configuration](../docs/theme-setup.md) : prévisualisation d’un thème non publié, filtres Search & Discovery, contrat des metafields, pages et politiques. Seul le contenu de ce dossier constitue le thème.

Le panier et le checkout utilisent les routes et API Shopify natives. Aucune donnée de démonstration n’est utilisée par le thème sur une vraie boutique. Les blocs de rayons, textes, collection d’accueil, photo du bandeau et couleurs sont configurables dans l’éditeur.
