// Runs on kiet.cybervidya.net. Copies the login token into extension storage — nothing else, nowhere else.
(() => {
  const KEY = 'authenticationtoken';
  let last = null;
  function check() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch { return; }
    if (!raw) return;
    const token = raw.replace(/^"|"$/g, '');
    if (token && token !== last) {
      last = token;
      chrome.storage.local.set({ kietToken: token, savedAt: Date.now() });
    }
  }
  check();
  setInterval(check, 2000); // the token appears right after login without a page reload
})();
