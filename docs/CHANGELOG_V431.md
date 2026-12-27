# Correctifs 1.3.1

- CORE : port par défaut cohérent à 8097.
- Réseau : sondes CORE, STORAGE, FAME et F&T RECHERCHE configurables; suppression du faux test PostgreSQL local 55432 (la base est testée par `SELECT 1`).
- Backup : statut `configured` au lieu de prétendre que le backup est déjà en ligne; délai Docker limité; validation des URL PostgreSQL; contrôle des fichiers vides; manifeste complet/partiel/échec.
- Agents : secrets chiffrés AES-256-GCM au repos; migration automatique des anciennes entrées en clair; HMAC, anti-rejeu et révocation conservés.
- Installation : sauvegarde des fichiers existants, prévalidation, tests internes, contrôle HTTP et rollback du code en cas d'échec.
- Aucune restauration ni suppression de données de production.
