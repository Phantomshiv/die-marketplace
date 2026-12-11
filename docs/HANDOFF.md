# Passation

Point d'entrée pour une personne (ou un Devin) qui reprend le projet sans accès à l'historique des sessions de Nizar.

## Travailler sur le dépôt

Le dépôt appartient au compte personnel `Phantomshiv`. Un collaborateur passe par un fork :

1. Forker `Phantomshiv/die-marketplace` sur son compte GitHub.
2. Connecter son compte GitHub à son Devin et lui donner accès au fork.
3. Une branche par sujet, PR du fork vers `Phantomshiv/die-marketplace:main`. Nizar relit et fusionne.

La CI (`.github/workflows/ci.yml`) lance lint, typecheck, tests, build, `test:pipeline` et gitleaks sur chaque PR.

## Lancer le backend

Node 22 (`.nvmrc`). Dans un shell non interactif, charger nvm d'abord : `. "$HOME/.nvm/nvm.sh"`.

```bash
cd backend
npm ci
npm run lint && npm run typecheck
npm test
npm run test:pipeline   # pipeline complet sur services simulés, sans clé
```

## État

| Phase | État |
| --- | --- |
| 1. Setup et architecture | Fusionnée |
| 2. Pipeline Drive -> Vision -> Pricing -> SKU -> brouillon Shopify | Fusionnée |
| 3. E-mail de validation Gmail et liens signés | Fusionnée |
| 4. Thème Shopify pixel art | En cours, PR ouvertes ci-dessous |
| 5. Déploiement | Fusionnée ([guide](deployment.md)) |

PR ouvertes :

- [#6](https://github.com/Phantomshiv/die-marketplace/pull/6) Thème Shopify : catalogue filtrable, expertise et aperçu interactif
- [#9](https://github.com/Phantomshiv/die-marketplace/pull/9) Thème : univers G.I. Joe, factions et collections de propriétaire
- [#12](https://github.com/Phantomshiv/die-marketplace/pull/12) Page « Notre histoire »

Les choix déjà faits (périmètre G.I. Joe, règles de prix, SKU, validation) sont dans [DECISIONS.md](DECISIONS.md) : les lire avant de modifier le backend.

## Secrets

Aucun secret n'est dans le dépôt ni dans ce document. La liste des variables et où les obtenir est dans [configuration.md](configuration.md). Seul `npm run test:pipeline` tourne sans clé ; pour appeler les vrais services, Nizar transmet les valeurs hors de git et elles sont ajoutées comme secrets dans le Devin du collaborateur.

## Documentation

- [Architecture](architecture.md)
- [Configuration](configuration.md)
- [Déploiement](deployment.md)
- [Plan de croissance](growth-plan.md)
