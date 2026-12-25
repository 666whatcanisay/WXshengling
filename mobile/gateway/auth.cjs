const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const equal = (a, b) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};
async function matchesPassword(password, stored) {
  if (typeof password !== 'string' || !password || password.length > 1024 || typeof stored !== 'string') return false;
  if (stored.startsWith('scrypt-v1:')) {
    const parts = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(stored);
    if (!parts) return false;
    const digest = await scrypt(password, parts[1], 64, { N:32768,r:8,p:3,maxmem:64*1024*1024 });
    return equal(digest.toString('hex'), parts[2]);
  }
  return equal(/^[a-f0-9]{64}$/.test(stored) ? hash('forest_camp_salt_' + password) : password, stored);
}
const publicUser = user => ({ id:user._id, openid:user._openid, username:user.username || '', nickname:user.nickname || '森林伙伴',
  avatar:user.avatar || '', level:user.level || 1, total_xp:user.total_xp || 0, streak_days:user.streak_days || 0,
  role:user.role === 'admin' ? 'admin' : 'user', is_new:false, created_at:user.created_at });
const allowedActions = new Set(require('./actions.json'));
module.exports = { hash, matchesPassword, publicUser, allowedActions };
