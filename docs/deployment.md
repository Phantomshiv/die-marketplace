# Déploiement et maintenance

Le backend est un seul processus Node.js (>= 22.13) sans base de données : il scrute Drive, crée les brouillons Shopify, envoie les e-mails et sert les liens d'action. Il doit tourner en continu et être joignable en HTTPS par le navigateur de l'administrateur.

## Prérequis

1. Les accès de [configuration.md](configuration.md) : app Shopify installée sur la boutique, client OAuth Google et refresh token, clé LLM, clé SerpApi ou eBay.
2. L'application Google **publiée** (Google Cloud Console > Audience). En mode Test, le refresh token expire au bout de 7 jours et le watcher s'arrête.
3. Un `JWT_SECRET` propre à la production : `openssl rand -hex 32`.

## Héberger le backend

N'importe quel hébergeur de conteneurs ou de services Node convient (Render, Railway, Fly.io, un VPS). Contraintes :

- **Une seule instance.** Deux instances traiteraient le même dépôt Drive en parallèle.
- **Toujours allumée.** Une offre qui met le service en veille sans trafic arrête la scrutation de Drive.
- **HTTPS public.** `PUBLIC_BASE_URL` doit être l'adresse publique exacte (sans `/` final) : elle est écrite dans les liens des e-mails.

Avec Docker :

```bash
docker build -t die-marketplace-backend backend
docker run -d --restart unless-stopped -p 3000:3000 --env-file backend/.env die-marketplace-backend
```

Sans Docker :

```bash
cd backend
npm ci && npm run build
NODE_ENV=production npm start
```

Sur un hébergeur géré : répertoire racine `backend`, build `npm ci && npm run build`, démarrage `npm start`, sonde de santé `GET /healthz`, variables de `.env.example` saisies comme secrets de la plateforme.

## Vérifier après déploiement

1. `curl https://<backend>/healthz` renvoie `{"status":"ok"}`.
2. Déposer une photo dans l'Inbox Drive. Après `DRIVE_SETTLE_SECONDS` + `DRIVE_POLL_INTERVAL_SECONDS` au plus (3 minutes par défaut), les logs affichent `« fichier » -> brouillon <SKU>`.
3. Le produit apparaît en brouillon dans l'admin Shopify, la photo est dans `Marketplace_Traites`, et l'e-mail « [À valider] » arrive sur `ADMIN_EMAIL`.
4. Le bouton « Publier » de l'e-mail ouvre une page de confirmation ; la confirmer passe le produit en ligne.

## Exploitation courante

| Situation | Quoi faire |
| --- | --- |
| Un dépôt atterrit dans `Marketplace_Erreurs` | Lire le fichier `.txt` créé à côté (cause de l'échec), corriger, puis redéposer la photo dans l'Inbox. |
| Lien d'e-mail expiré (72 h par défaut, `JWT_TTL_HOURS`) | Publier ou archiver le brouillon directement dans l'admin Shopify. |
| Prix suggéré à ajuster | Modifier le prix dans l'admin (bouton « Modifier ») avant de publier. |
| Rotation d'un secret | Mettre à jour la variable sur l'hébergeur et redémarrer. Changer `JWT_SECRET` invalide tous les liens déjà envoyés. |
| Refresh token Google révoqué ou expiré | Relancer `npm run google:auth` (voir configuration.md) et mettre à jour `GOOGLE_REFRESH_TOKEN`. |
| Mise à jour du code | Redéployer `main`. Un dépôt en cours de traitement est repris sans doublon : le brouillon est retrouvé par son tag `drive-<id>`. |

## Limites connues

- **Prix** : les comparables sont des annonces en cours (SerpApi et eBay Browse ne donnent plus les ventes terminées). Une décote de 10 % est appliquée au prix suggéré pour compenser.
- **Gemini** : utiliser une clé Google AI Studio (`GEMINI_ENDPOINT=ai-studio`). Une clé Vertex AI en mode express subit des refus intermittents.
- **Validation** : pensée pour un seul administrateur ; deux clics contraires simultanés sur le même brouillon ne sont pas arbitrés.
- **Quotas** : chaque objet consomme un appel LLM Vision et quelques recherches SerpApi ; surveiller les quotas des deux comptes.
