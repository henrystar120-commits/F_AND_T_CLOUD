'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');

const run = promisify(execFile);

async function findDocker() {
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files',
      'Docker', 'Docker', 'resources', 'bin', 'docker.exe'),
    path.join(process.env.ProgramW6432 || 'C:\\Program Files',
      'Docker', 'Docker', 'resources', 'bin', 'docker.exe')
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  try {
    const { stdout } = await run('where.exe', ['docker.exe'], {
      timeout: 3000,
      windowsHide: true
    });
    const found = stdout.split(/\r?\n/).map(x => x.trim()).find(Boolean);
    if (found) return found;
  } catch {}

  return 'docker.exe';
}

async function status() {
  try {
    const docker = await findDocker();

    const options = {
      timeout: 10000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024
    };

    const { stdout: versionOutput } = await run(
      docker,
      ['info', '--format', '{{.ServerVersion}}'],
      options
    );

    const { stdout: list } = await run(
      docker,
      ['ps', '--format', '{{json .}}'],
      options
    );

    const containers = list
      .split(/\r?\n/)
      .filter(Boolean)
      .map(line => {
        try {
          const x = JSON.parse(line);
          return {
            id: x.ID,
            name: x.Names,
            image: x.Image,
            state: x.State,
            status: x.Status
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    return {
      status: 'online',
      engine: 'Docker Desktop',
      engineVersion: versionOutput.trim(),
      dockerExecutable: docker,
      runningContainers: containers.length,
      containers
    };
  } catch (error) {
    return {
      status: 'not_available',
      message: 'Docker CLI ou Docker Engine inaccessible.',
      diagnostic: error.message
    };
  }
}

module.exports = { status };
