'use strict';

const fs = require('node:fs/promises');
const nativeFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const BACKUPS = path.join(ROOT, 'data', 'backups');
const ALLOWED = ['config/services.json'];
const DOCKER = process.env.FNT_DOCKER_PATH || 'docker';
const DB_IMAGE = process.env.FNT_BACKUP_POSTGRES_IMAGE || 'postgres:17-alpine';
const STORAGE_VOLUME = (process.env.FNT_STORAGE_DOCKER_VOLUME || '').trim();
const MAX_RUNTIME_MS = Math.max(30000, Math.min(Number(process.env.FNT_BACKUP_TIMEOUT_MS) || 30 * 60 * 1000, 2 * 60 * 60 * 1000));

function runToFile(command, args, env, outputPath, timeoutMs = MAX_RUNTIME_MS) {
  return new Promise((resolve, reject) => {
    const out = nativeFs.createWriteStream(outputPath, { flags: 'wx' });
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let child;

    const cleanup = async () => {
      if (!out.destroyed) out.destroy();
      await fs.rm(outputPath, { force: true }).catch(() => {});
    };
    const fail = async error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      await cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child && !child.killed) child.kill();
    }, timeoutMs);

    try {
      child = spawn(command, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      void fail(error);
      return;
    }

    child.stdout.pipe(out);
    child.stderr.on('data', chunk => {
      if (stderr.length < 6000) stderr += chunk.toString();
    });
    out.on('error', error => {
      if (child && !child.killed) child.kill();
      void fail(error);
    });
    child.on('error', error => void fail(error));
    child.on('close', code => {
      clearTimeout(timer);
      out.end(async () => {
        if (settled) return;
        if (timedOut) {
          settled = true;
          await fs.rm(outputPath, { force: true }).catch(() => {});
          return reject(new Error(`${command} a dépassé le délai maximal (${Math.round(timeoutMs / 1000)} s).`));
        }
        if (code === 0) {
          settled = true;
          return resolve({ stderr: stderr.trim() });
        }
        settled = true;
        await fs.rm(outputPath, { force: true }).catch(() => {});
        reject(new Error((stderr.trim() || `${command} terminé avec le code ${code}`).slice(0, 500)));
      });
    });
  });
}

async function sha256(file) {
  const hash = crypto.createHash('sha256');
  const stream = nativeFs.createReadStream(file);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

async function fileInfo(file, name) {
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.size === 0) throw new Error(`Artefact vide ou invalide : ${name}`);
  return { name, bytes: stat.size, sha256: await sha256(file) };
}

function postgresEnvironment(databaseUrl) {
  let parsed;
  try { parsed = new URL(databaseUrl); } catch { throw new Error('URL PostgreSQL invalide.'); }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname || !parsed.pathname.replace(/^\/+/, '')) {
    throw new Error('URL PostgreSQL invalide ou incomplète.');
  }
  const env = { ...process.env };
  env.PGHOST = decodeURIComponent(parsed.hostname.replace(/^\[|\]$/g, ''));
  env.PGPORT = parsed.port || '5432';
  env.PGUSER = decodeURIComponent(parsed.username);
  env.PGPASSWORD = decodeURIComponent(parsed.password);
  env.PGDATABASE = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  const params = parsed.searchParams;
  for (const [queryKey, envKey] of [
    ['sslmode', 'PGSSLMODE'], ['application_name', 'PGAPPNAME'], ['options', 'PGOPTIONS']
  ]) {
    if (params.has(queryKey)) env[envKey] = params.get(queryKey);
  }
  return env;
}

async function dockerVolumeExists(volume) {
  if (!volume || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(volume)) return false;
  return new Promise(resolve => {
    let done = false;
    const finish = value => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
    const child = spawn(DOCKER, ['volume', 'inspect', volume], { windowsHide: true, stdio: 'ignore' });
    const timer = setTimeout(() => { child.kill(); finish(false); }, 8000);
    child.on('error', () => finish(false));
    child.on('close', code => finish(code === 0));
  });
}

async function createSnapshot() {
  await fs.mkdir(BACKUPS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const folderName = `fnt-backup-${stamp}`;
  const folder = path.join(BACKUPS, folderName);
  await fs.mkdir(folder, { recursive: false });
  const result = {
    name: folderName,
    createdAt: new Date().toISOString(),
    status: 'partial',
    components: [],
    warnings: [],
    safety: 'Aucune restauration, suppression ou modification de volume/base de production.'
  };

  try {
    const config = {
      format: 'fnt-core-config-v3',
      createdAt: result.createdAt,
      scope: 'Configuration CORE explicitement autorisée; secrets et fichiers .env exclus.',
      files: {}
    };
    for (const rel of ALLOWED) {
      try {
        config.files[rel] = await fs.readFile(path.join(ROOT, rel), 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        result.warnings.push(`Configuration absente : ${rel}`);
      }
    }
    const configPath = path.join(folder, 'core-config.json');
    await fs.writeFile(configPath, JSON.stringify(config, null, 2), { flag: 'wx', mode: 0o600 });
    result.components.push({ id: 'core_config', status: 'ok', ...(await fileInfo(configPath, 'core-config.json')) });

    const databaseUrl = process.env.FNT_DATABASE_URL || process.env.DATABASE_URL || '';
    if (!databaseUrl) {
      result.components.push({ id: 'database', status: 'skipped', reason: 'FNT_DATABASE_URL / DATABASE_URL non configurée.' });
    } else {
      const dbPath = path.join(folder, 'postgres.dump');
      let childEnv;
      try { childEnv = postgresEnvironment(databaseUrl); }
      catch (error) {
        result.components.push({ id: 'database', status: 'failed', reason: String(error.message).slice(0, 300) });
      }
      let dbDone = false;
      let localError = '';
      if (childEnv) {
        try {
          await runToFile('pg_dump', ['--format=custom', '--no-owner', '--no-acl'], childEnv, dbPath);
          dbDone = true;
        } catch (error) {
          localError = String(error.message || error).slice(0, 300);
          await fs.rm(dbPath, { force: true }).catch(() => {});
        }
        if (!dbDone) {
          try {
            const dockerArgs = ['run', '--rm'];
            for (const key of ['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE', 'PGAPPNAME', 'PGOPTIONS']) {
              if (childEnv[key] !== undefined) dockerArgs.push('-e', key);
            }
            dockerArgs.push(DB_IMAGE, 'pg_dump', '--format=custom', '--no-owner', '--no-acl');
            await runToFile(DOCKER, dockerArgs, childEnv, dbPath);
            dbDone = true;
          } catch (error) {
            await fs.rm(dbPath, { force: true }).catch(() => {});
            result.components.push({
              id: 'database',
              status: 'failed',
              reason: `pg_dump local et Docker indisponibles. ${String(error.message || localError).slice(0, 300)}`
            });
          }
        }
      }
      if (dbDone) result.components.push({ id: 'database', status: 'ok', ...(await fileInfo(dbPath, 'postgres.dump')) });
    }

    if (!STORAGE_VOLUME) {
      result.components.push({ id: 'storage', status: 'skipped', reason: 'FNT_STORAGE_DOCKER_VOLUME non configurée.' });
    } else if (!(await dockerVolumeExists(STORAGE_VOLUME))) {
      result.components.push({ id: 'storage', status: 'failed', reason: 'Volume Docker introuvable ou Docker indisponible; aucune donnée modifiée.' });
    } else {
      const storagePath = path.join(folder, 'ft-storage-objects.tar.gz');
      try {
        await runToFile(DOCKER, [
          'run', '--rm', '-v', `${STORAGE_VOLUME}:/source:ro`,
          'alpine:3.20', 'tar', '-czf', '-', '-C', '/source', '.'
        ], process.env, storagePath);
        result.components.push({
          id: 'storage', status: 'ok', volume: STORAGE_VOLUME,
          ...(await fileInfo(storagePath, 'ft-storage-objects.tar.gz'))
        });
      } catch (error) {
        await fs.rm(storagePath, { force: true }).catch(() => {});
        result.components.push({ id: 'storage', status: 'failed', reason: String(error.message || 'Archive STORAGE impossible').slice(0, 400) });
      }
    }

    const successful = result.components.filter(x => x.status === 'ok').length;
    const failures = result.components.filter(x => x.status === 'failed').length;
    const skipped = result.components.filter(x => x.status === 'skipped').length;
    result.status = failures === 0 && skipped === 0 ? 'complete' : (successful > 0 ? 'partial' : 'failed');
    result.summary = { successful, failed: failures, skipped };
    await fs.writeFile(path.join(folder, 'manifest.json'), JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
    return { ...result, manifest: 'manifest.json', directory: folder };
  } catch (error) {
    result.status = 'failed';
    result.error = String(error.message || 'Backup failed').slice(0, 400);
    await fs.writeFile(path.join(folder, 'manifest.json'), JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 }).catch(() => {});
    return { ...result, manifest: 'manifest.json', directory: folder };
  }
}

async function listSnapshots() {
  await fs.mkdir(BACKUPS, { recursive: true });
  const names = (await fs.readdir(BACKUPS))
    .filter(name => /^fnt-backup-[\w.-]+$/.test(name))
    .sort().reverse().slice(0, 50);
  return Promise.all(names.map(async name => {
    const dir = path.join(BACKUPS, name);
    let manifest = null;
    try { manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8')); } catch {}
    const stat = await fs.stat(dir);
    return {
      name,
      status: manifest?.status || 'unknown',
      createdAt: manifest?.createdAt || stat.mtime.toISOString(),
      summary: manifest?.summary || null
    };
  }));
}

async function status() {
  const databaseConfigured = Boolean(process.env.FNT_DATABASE_URL || process.env.DATABASE_URL);
  const storageVolumeConfigured = Boolean(STORAGE_VOLUME);
  const storageVolumeAvailable = storageVolumeConfigured && await dockerVolumeExists(STORAGE_VOLUME);
  const ready = databaseConfigured && storageVolumeAvailable;
  return {
    status: ready ? 'configured' : 'limited',
    mode: 'PostgreSQL custom dump + archive Docker du volume STORAGE en lecture seule + configuration CORE',
    databaseConfigured,
    storageVolumeConfigured,
    storageVolumeAvailable,
    automaticRestore: false,
    note: ready
      ? 'Configuration présente uniquement. Créez une sauvegarde puis vérifiez son manifeste avant de la considérer valide.'
      : 'Configuration incomplète : PostgreSQL ou volume STORAGE absent/indisponible. Les sauvegardes peuvent être partielles.'
  };
}

module.exports = { createSnapshot, listSnapshots, status };
