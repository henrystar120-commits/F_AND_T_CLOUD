'use strict';
const { Client } = require('pg');

async function status() {
  const url = process.env.FNT_DATABASE_URL || process.env.DATABASE_URL || '';
  if (!url) return { status: 'not_configured', message: 'FNT_DATABASE_URL non configurée.' };
  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    ssl: process.env.FNT_DATABASE_SSL === 'disable' ? false : { rejectUnauthorized: process.env.FNT_DATABASE_SSL_REJECT_UNAUTHORIZED === 'true' }
  });
  try {
    await client.connect();
    const result = await client.query('SELECT 1 AS ok');
    return { status: result.rows?.[0]?.ok === 1 ? 'online' : 'degraded', message: 'Connexion PostgreSQL vérifiée par SELECT 1.', checkedAt: new Date().toISOString() };
  } catch (e) {
    return { status: 'unreachable', message: String(e.message || 'Connexion PostgreSQL impossible').slice(0, 220), checkedAt: new Date().toISOString() };
  } finally {
    try { await client.end(); } catch {}
  }
}
module.exports = { status };
