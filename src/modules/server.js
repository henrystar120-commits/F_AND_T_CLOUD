'use strict';
const os = require('node:os');
function status() {
  return {
    status: 'online',
    hostname: os.hostname(),
    platform: os.platform(),
    release: os.release(),
    architecture: os.arch(),
    cpuCount: os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytes: os.freemem(),
    uptimeSeconds: Math.floor(os.uptime()),
    note: 'Informations de la machine qui exécute le CORE, pas un inventaire de serveurs distants.'
  };
}
module.exports = { status };
