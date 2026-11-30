// Runs only on your own Attendance Register page. Passes the token to the page by message — never in the URL.
(() => {
  if (!document.getElementById('kiet-extension-installed')) {
    const m = document.createElement('div');
    m.id = 'kiet-extension-installed';
    m.style.display = 'none';
    document.body.appendChild(m);
  }
  const send = (token) =>
    window.postMessage({ source: 'kiet-bridge', type: 'token', token }, window.location.origin);

  window.postMessage({ source: 'kiet-bridge', type: 'hello' }, window.location.origin);

  chrome.storage.local.get(['kietToken'], (r) => { if (r && r.kietToken) send(r.kietToken); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.kietToken && changes.kietToken.newValue) send(changes.kietToken.newValue);
  });
})();
