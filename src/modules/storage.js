'use strict';
async function status() {
  const url = process.env.FNT_STORAGE_HEALTH_URL || 'http://127.0.0.1:8080/api/health';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const r = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' }, redirect: 'error' });
    const body = await r.json().catch(() => ({}));
    return { status: r.ok && body.ok !== false ? 'online' : 'degraded', httpStatus: r.status, service: body.service || null, durable: body.durable === true, checkedAt: new Date().toISOString() };
  } catch (e) {
    return { status: 'unreachable', message: String(e.message || 'Storage indisponible').slice(0, 160), checkedAt: new Date().toISOString() };
  } finally { clearTimeout(timer); }
}
module.exports = { status };
