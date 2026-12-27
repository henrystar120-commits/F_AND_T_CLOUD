# F&T CLOUD 1.3.1 — Guide de sauvegarde et de reprise

## Avant de compter sur une sauvegarde
1. Vérifier `manifest.json` : chaque composant requis doit avoir `status: "ok"`.
2. Contrôler les empreintes SHA-256 et les tailles des artefacts.
3. Copier le dossier complet sur un support distinct ou un stockage distant fiable.
4. Conserver l'original intact et effectuer les essais de restauration dans des ressources isolées.

## PostgreSQL
`postgres.dump` est un dump logique au format custom. Le module utilise d'abord `pg_dump` local, puis l'image Docker PostgreSQL en repli. Le dump doit être testé dans une base temporaire indépendante. Ne jamais utiliser `--clean` contre une base de production.

## F&T STORAGE
`ft-storage-objects.tar.gz` archive le contenu du volume Docker explicitement configuré, monté en lecture seule. Un test de restauration doit utiliser un nouveau volume temporaire ou un répertoire isolé. Ne jamais extraire sur le volume actif.

## Limites
- F&T CLOUD ne restaure automatiquement ni base ni média.
- Les sauvegardes sont locales et non chiffrées par ce module.
- Un état `configured` signifie uniquement que les paramètres sont présents. Il ne prouve pas qu'une sauvegarde a réussi.
- Une sauvegarde `partial` n'est pas une sauvegarde complète.
- Un dump réussi ne prouve pas à lui seul que l'application entière peut être restaurée.
