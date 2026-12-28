'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const FILE = path.resolve(process.env.FNT_AGENT_DATA_FILE || path.resolve(__dirname, '..', '..', 'data', 'agents.json'));
const ID = /^[a-zA-Z0-9_-]{3,48}$/;

function encryptionKey() {
  const raw = process.env.FNT_AGENT_ENCRYPTION_KEY || '';
  let key;
  try { key = Buffer.from(raw, 'base64'); } catch {}
  if (!key || key.length !== 32) throw new Error('FNT_AGENT_ENCRYPTION_KEY absente ou invalide (clé Base64 de 32 octets requise).');
  return key;
}

function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function decryptSecret(agent) {
  if (typeof agent.secret === 'string' && agent.secret) return agent.secret; // migration from earlier plaintext records
  const item = agent.secretEnc;
  if (!item || item.v !== 1) return '';
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(item.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(item.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(item.data, 'base64')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}

async function read() {
  try {
    const data = JSON.parse(await fs.readFile(FILE, 'utf8'));
    return Array.isArray(data.agents) ? data : { version: 3, agents: [] };
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 3, agents: [] };
    throw error;
  }
}

async function write(data) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const normalized = {
    version: 3,
    agents: data.agents.map(agent => {
      const copy = { ...agent };
      const secret = decryptSecret(agent);
      delete copy.secret;
      if (secret) copy.secretEnc = encryptSecret(secret);
      return copy;
    })
  };
  const temp = `${FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(temp, JSON.stringify(normalized, null, 2), { mode: 0o600 });
  await fs.rename(temp, FILE);
}

function token() { return crypto.randomBytes(32).toString('hex'); }

async function create(input) {
  if (!input || !ID.test(String(input.id || ''))) {
    throw new Error('Agent ID invalide (3-48 caractères alphanumériques, _ ou -).');
  }
  encryptionKey(); // fail closed rather than persist credentials in plaintext
  const data = await read();
  if (data.agents.some(agent => agent.id === input.id)) throw new Error('Agent déjà enregistré.');
  const secret = token();
  const now = new Date().toISOString();
  const agent = {
    id: input.id,
    name: String(input.name || input.id).slice(0, 64),
    os: String(input.os || 'unknown').slice(0, 40),
    secretEnc: encryptSecret(secret),
    createdAt: now,
    lastSeen: null,
    lastTimestamp: 0,
    revokedAt: null,
    telemetry: null
  };
  data.agents.push(agent);
  await write(data);
  return { id: agent.id, name: agent.name, secret, controllerPath: '/api/agents/heartbeat' };
}

async function list() {
  const data = await read();
  return data.agents.map(({ secret, secretEnc, lastTimestamp, ...agent }) => ({
    ...agent,
    online: !agent.revokedAt && agent.lastSeen && Date.now() - Date.parse(agent.lastSeen) < 90000 ? true : false,
    telemetry: agent.telemetry || null
  }));
}

function verify(secret, raw, timestamp, signature) {
  const numeric = Number(timestamp);
  if (!secret || !Number.isSafeInteger(numeric) || Math.abs(Date.now() - numeric) > 60000 ||
      !/^[a-f0-9]{64}$/i.test(signature || '')) return false;
  const expected = crypto.createHmac('sha256', secret).update(String(timestamp) + '.' + raw).digest('hex');
  const actualBuffer = Buffer.from(signature, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

async function heartbeat(raw, timestamp, id, signature) {
  const data = await read();
  const agent = data.agents.find(item => item.id === id);
  if (!agent || agent.revokedAt || !verify(decryptSecret(agent), raw, timestamp, signature)) return false;
  const stamp = Number(timestamp);
  if (stamp <= Number(agent.lastTimestamp || 0)) return false;
  let payload;
  try { payload = JSON.parse(raw); } catch { return false; }
  if (payload.id !== id || !payload.host || !payload.os || !payload.agentVersion) return false;

  agent.lastTimestamp = stamp;
  agent.lastSeen = new Date().toISOString();
  agent.telemetry = {
    receivedAt: agent.lastSeen,
    host: String(payload.host).slice(0, 80),
    os: String(payload.os).slice(0, 80),
    platform: String(payload.platform).slice(0, 40),
    arch: String(payload.arch).slice(0, 30),
    cpuCount: Number(payload.cpuCount) || 0,
    totalMemoryBytes: Number(payload.totalMemoryBytes) || 0,
    freeMemoryBytes: Number(payload.freeMemoryBytes) || 0,
    uptimeSeconds: Number(payload.uptimeSeconds) || 0,
    agentVersion: String(payload.agentVersion).slice(0, 20)
  };
  await write(data);
  return true;
}

async function revoke(id) {
  const data = await read();
  const agent = data.agents.find(item => item.id === id);
  if (!agent) return false;
  agent.revokedAt = new Date().toISOString();
  agent.secretEnc = encryptSecret(token());
  delete agent.secret;
  await write(data);
  return true;
}


async function rotate(id) {
  id = String(id || '');
  if (!ID.test(id)) throw new Error('Agent ID invalide.');
  encryptionKey();

  const data = await read();
  const agent = data.agents.find(item => item.id === id);
  if (!agent) return null;
  if (agent.revokedAt) throw new Error('Agent révoqué : réactivation explicite requise.');

  const secret = token();
  agent.secretEnc = encryptSecret(secret);
  delete agent.secret;
  agent.lastSeen = null;
  agent.lastTimestamp = 0;
  agent.telemetry = null;

  await write(data);
  return { id: agent.id, name: agent.name, secret, controllerPath: '/api/agents/heartbeat' };
}
async function migrateSecrets() {
  const data = await read();
  const legacy = data.agents.some(agent => typeof agent.secret === 'string' && agent.secret);
  if (legacy) await write(data);
  return { migrated: legacy, agents: data.agents.length };
}

module.exports = { create, list, heartbeat, revoke, rotate, migrateSecrets };
