# F&T CLOUD 1.3 — Backup & Disaster Recovery

Built from the validated F&T CLOUD 1.2 source. Installs side-by-side on `127.0.0.1:8097`; it does not replace V4.2 or modify live FAME/database/storage data during installation.

## Backup components
- CORE: allow-listed `config/services.json` only; `.env` and secrets are excluded.
- PostgreSQL: logical custom-format dump using local `pg_dump`, or the official PostgreSQL Docker image as fallback. `FNT_DATABASE_URL` (or `DATABASE_URL`) is passed through the process environment and is never written to the manifest.
- F&T STORAGE: optional Docker named-volume archive. Set `FNT_STORAGE_DOCKER_VOLUME` to the exact existing volume name. The volume is mounted read-only; no service is stopped.
- Every completed artifact gets a SHA-256 digest in `manifest.json`.

Backups are stored under `data/backups/`. No automatic deletion or restore is performed. Incomplete components are marked `skipped` or `failed`; the dashboard must not report them as complete. A local backup is not disaster-proof: copy it to a separate trusted location and test restore procedures independently.

## Protected endpoints
- `GET /api/backup/list`
- `POST /api/backup/create`

Both require the configured admin bearer token. Do not share that token. No remote shell, database restore, volume restore, or destructive action is exposed.
