# die-marketplace

Marketplace Shopify consacrée exclusivement aux figurines G.I. Joe, au style pixel art, dont les fiches produits sont créées automatiquement à partir de photos déposées dans Google Drive.

```
Google Drive (photos) -> Vision IA -> Pricing marché -> SKU + fiche -> Shopify (DRAFT) -> e-mail Gmail -> validation en 1 clic -> ACTIVE
```

## Arborescence

| Dossier | Contenu |
| --- | --- |
| `backend/` | Service d'automatisation Node.js / TypeScript (Fastify) |
| `shopify-theme/` | Thème Shopify pixel art (Liquid, CSS, JS vanilla) |
| `docs/` | Architecture, variables d'environnement, accès à fournir |
| `.github/workflows/` | CI : lint, typecheck, tests, build |

## Démarrage du backend

```bash
cd backend
npm ci
cp ../.env.example .env   # puis renseigner les valeurs
npm run dev               # http://localhost:3000/healthz
```

| Commande | Rôle |
| --- | --- |
| `npm run lint` | ESLint |
| `npm run typecheck` | Vérification des types |
| `npm test` | Tests unitaires (Vitest) |
| `npm run test:pipeline` | Simulation du pipeline complet, sans réseau ni clé (voir ci-dessous) |
| `npm run google:auth` | Génère le refresh token Google (Drive + Gmail) |
| `npm run build` | Compilation vers `dist/` |

## Documentation

- [Architecture](docs/architecture.md)
- [Variables d'environnement et accès à fournir](docs/configuration.md)
- [Déploiement et maintenance](docs/deployment.md)
- [Plan de croissance](docs/growth-plan.md)
- [Passation pour un nouveau collaborateur](docs/HANDOFF.md)

## Avancement

- [x] Phase 1 : setup et architecture
- [x] Phase 2 : backend IA et pricing engine
- [x] Phase 3 : Gmail et endpoints de validation
- [ ] Phase 4 : thème Shopify rétro pixel
- [x] Phase 5 : documentation et déploiement
