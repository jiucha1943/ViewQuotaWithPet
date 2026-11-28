// Fixed-purpose Windows identity helper: no raw tokens or arbitrary credential targets.
function createAntigravityCredentialStore() {
  let helper;
  return {
    openSession(options) {
      helper ||= require("./windows-agy-identity").createWindowsAgyIdentity();
      return helper.openSession(options);
    },
    dispose() {
      const previous = helper;
      helper = null;
      return previous?.dispose();
    },
  };
}
module.exports = { createAntigravityCredentialStore };
