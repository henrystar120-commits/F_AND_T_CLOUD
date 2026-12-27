# F&T CLOUD 1.3.1 — Sécurité des agents

- Les agents initient des heartbeats sortants; aucun port de gestion entrant n'est ouvert.
- Chaque agent reçoit un secret aléatoire de 256 bits.
- Les secrets sont chiffrés au repos avec AES-256-GCM et `FNT_AGENT_ENCRYPTION_KEY`.
- Les signatures HMAC-SHA256 couvrent l'horodatage et le corps exact.
- Fenêtre d'horloge de 60 secondes et horodatage strictement croissant contre le rejeu.
- La révocation invalide immédiatement le secret.
- L'API admin utilise `FNT_ADMIN_TOKEN`.
- Télémétrie uniquement : aucun shell distant, PowerShell, SSH, commande Docker ou exécution arbitraire.
- Le contrôleur reste lié à 127.0.0.1 tant qu'un reverse proxy TLS, pare-feu, limitation de débit et contrôles d'accès n'ont pas été configurés.
- Ne jamais partager les secrets dans une conversation ou un canal public.
- Les enregistrements d'agents en clair issus d'une version antérieure sont migrés vers le chiffrement lors de leur prochaine écriture; conserver `FNT_AGENT_ENCRYPTION_KEY` pour pouvoir les relire.
