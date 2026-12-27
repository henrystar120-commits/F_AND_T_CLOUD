'use strict';
const crypto = require('node:crypto');
function tokenConfigured() { return Boolean(process.env.FNT_ADMIN_TOKEN && process.env.FNT_ADMIN_TOKEN.length >= 32); }
function authorized(req) {
  const token = process.env.FNT_ADMIN_TOKEN || '';
  const header = req.headers.authorization || '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!tokenConfigured() || !supplied) return false;
  const a = Buffer.from(token), b = Buffer.from(supplied);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
module.exports = { tokenConfigured, authorized };
