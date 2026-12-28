'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'fnt-cloud-131-'));
  process.env.FNT_AGENT_DATA_FILE = path.join(temp, 'agents.json');
  process.env.FNT_AGENT_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
  const agents = require('../src/modules/agents');

  try {
    await fs.writeFile(process.env.FNT_AGENT_DATA_FILE, JSON.stringify({
      version: 2,
      agents: [{ id: 'legacy-01', name: 'Legacy', secret: 'legacy-secret-test', createdAt: new Date().toISOString(), lastTimestamp: 0 }]
    }));
    const migration = await agents.migrateSecrets();
    assert.equal(migration.migrated, true);
    const migrated = await fs.readFile(process.env.FNT_AGENT_DATA_FILE, 'utf8');
    assert.ok(!migrated.includes('legacy-secret-test'), 'Les anciens secrets doivent être chiffrés au démarrage.');

    const created = await agents.create({ id: 'test-agent-01', name: 'Agent test', os: 'Linux' });
    assert.equal(created.id, 'test-agent-01');
    const saved = await fs.readFile(process.env.FNT_AGENT_DATA_FILE, 'utf8');
    assert.ok(!saved.includes(created.secret), 'Le secret ne doit pas être enregistré en clair.');
    assert.ok(saved.includes('secretEnc'), 'Le secret chiffré doit être présent.');

    const oldSecret = created.secret;
    const rotated = await agents.rotate(created.id);
    assert.equal(rotated.id, created.id);
    assert.notEqual(rotated.secret, oldSecret, 'La rotation doit créer un nouveau secret.');

    const timestamp = String(Date.now());
    const payload = JSON.stringify({
      id: created.id, host: 'test-host', os: 'Linux',
      platform: 'linux', arch: 'x64', cpuCount: 2,
      totalMemoryBytes: 1024, freeMemoryBytes: 512,
      uptimeSeconds: 10, agentVersion: '1.1.0'
    });
    const signature = crypto.createHmac('sha256', rotated.secret)
      .update(timestamp + '.' + payload).digest('hex');

    const oldSignature = crypto.createHmac('sha256', oldSecret).update(timestamp + '.' + payload).digest('hex');
    assert.equal(await agents.heartbeat(payload, timestamp, created.id, oldSignature), false, 'L ancien secret doit être rejeté.');
    assert.equal(await agents.heartbeat(payload, timestamp, created.id, signature), true);
    assert.equal(await agents.heartbeat(payload, timestamp, created.id, signature), false, 'Le rejeu doit être rejeté.');
    assert.equal((await agents.list()).find(agent => agent.id === created.id).online, true);
    assert.equal(await agents.revoke(created.id), true);
    assert.equal(await agents.heartbeat(payload, String(Date.now() + 1), created.id, signature), false);
    console.log('OK: enrollment, chiffrement AES-GCM, heartbeat HMAC, anti-rejeu et révocation.');
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
