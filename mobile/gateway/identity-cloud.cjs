// Identity is supplied only after the gateway verifies a database-backed session.
// AsyncLocalStorage prevents concurrent requests from sharing another user's identity.
const realCloud = require('wx-server-sdk');
const { AsyncLocalStorage } = require('node:async_hooks');
const identities = new AsyncLocalStorage();
module.exports = {
  ...realCloud,
  getWXContext() { return identities.getStore() || {}; },
  withIdentity(identity, callback) { return identities.run(identity, callback); },
};
