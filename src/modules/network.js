'use strict';

const net = require('node:net');
const http = require('node:http');
const https = require('node:https');

function tcpProbe(host, port, timeout = 2500) {
  return new Promise(resolve => {
    const socket = new net.Socket();
    let finished = false;
    const done = result => {
      if (finished) return;
      finished = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeout);
    socket.once('connect', () => done({ status: 'online', host, port }));
    socket.once('timeout', () => done({ status: 'offline', host, port, reason: 'timeout' }));
    socket.once('error', error => done({ status: 'offline', host, port, reason: error.code || error.message }));
    socket.connect(port, host);
  });
}

function httpProbe(url, timeout = 3500) {
  return new Promise(resolve => {
    let parsed;
    try { parsed = new URL(url); } catch { return resolve({ status: 'invalid_url', url }); }
    if (!['http:', 'https:'].includes(parsed.protocol)) return resolve({ status: 'invalid_url', url });
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(parsed, {
      timeout,
      headers: { 'User-Agent': 'FT-CLOUD-NETWORK/1.3' }
    }, response => {
      response.resume();
      resolve({
        status: response.statusCode >= 200 && response.statusCode < 400 ? 'online' : 'degraded',
        httpStatus: response.statusCode,
        url
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 'offline', url, reason: 'timeout' });
    });
    req.on('error', error => resolve({ status: 'offline', url, reason: error.code || error.message }));
  });
}

function portFromEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] || String(fallback), 10);
  return Number.isInteger(value) && value > 0 && value <= 65535 ? value : fallback;
}

async function status() {
  const fameUrl = process.env.FNT_FAME_HEALTH_URL || 'http://127.0.0.1:3000/api/health';
  const coreUrl = process.env.FNT_CORE_HEALTH_URL || 'http://127.0.0.1:8097/api/health';
  const storageUrl = process.env.FNT_STORAGE_HEALTH_URL || 'http://127.0.0.1:8080/api/health';
  const rechercheHost = process.env.FNT_RECHERCHE_HOST || '127.0.0.1';
  const recherchePort = portFromEnv('FNT_RECHERCHE_PORT', 8787);

  const checks = await Promise.all([
    httpProbe(coreUrl),
    httpProbe(storageUrl),
    httpProbe(fameUrl),
    tcpProbe(rechercheHost, recherchePort)
  ]);

  const services = [
    { id: 'core', name: 'F&T CLOUD CORE', ...checks[0] },
    { id: 'storage', name: 'F&T STORAGE', ...checks[1] },
    { id: 'fame', name: 'FAME', ...checks[2] },
    { id: 'recherche', name: 'F&T RECHERCHE', ...checks[3] }
  ];
  const online = services.filter(item => item.status === 'online').length;
  return {
    status: online === services.length ? 'online' : online > 0 ? 'degraded' : 'offline',
    mode: 'sondes locales configurables',
    onlineServices: online,
    totalServices: services.length,
    services,
    databaseProbe: 'Voir F&T DATABASE : SELECT 1 dans le module database.',
    publicGateway: {
      status: 'not_deployed',
      note: 'La passerelle publique HTTPS nécessite un déploiement séparé.'
    }
  };
}

module.exports = { status };
