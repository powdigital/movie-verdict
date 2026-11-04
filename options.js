(() => {
  'use strict';

  const MV = globalThis.MV;
  const $ = (id) => document.getElementById(id);
  const f = {
    apiKey: $('apiKey'),
    model: $('model'),
    maxUses: $('maxUses'),
    cacheDays: $('cacheDays'),
    domains: $('domains'),
  };
  const statusEl = $('status');

  function say(msg, tone) {
    statusEl.textContent = msg;
    statusEl.className = 'status-line' + (tone ? ' ' + tone : '');
  }

  function updateCount() {
    const n = MV.parseDomains(f.domains.value).length;
    $('domainCount').textContent = '(' + n + ')';
  }

  function read() {
    return {
      apiKey: f.apiKey.value.trim(),
      model: f.model.value.trim() || MV.DEFAULTS.model,
      maxUses: MV.clampInt(f.maxUses.value, 1, 8, MV.DEFAULTS.maxUses),
      cacheDays: MV.clampInt(f.cacheDays.value, 0, 30, MV.DEFAULTS.cacheDays),
      domains: MV.parseDomains(f.domains.value).join('\n'),
    };
  }

  async function load() {
    const s = await MV.loadSettings(chrome.storage.local);
    f.apiKey.value = s.apiKey;
    f.model.value = s.model;
    f.maxUses.value = s.maxUses;
    f.cacheDays.value = s.cacheDays;
    f.domains.value = s.domains;
    updateCount();
  }

  async function save() {
    const s = read();
    await chrome.storage.local.set(s);
    f.maxUses.value = s.maxUses;
    f.cacheDays.value = s.cacheDays;
    f.model.value = s.model;
    f.domains.value = s.domains;
    updateCount();
    say('Saved.', 'good');
  }

  async function test() {
    const s = read();
    if (!s.apiKey) { say('Enter an API key first.', 'bad'); return; }
    say('Testing...');
    try {
      const res = await fetch(MV.API_URL, {
        method: 'POST',
        headers: MV.headers(s.apiKey),
        body: JSON.stringify(MV.buildTestRequest(s)),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((body.error && body.error.message) || 'HTTP ' + res.status);
      say('Connection works. Key, model, search tool and source list accepted.', 'good');
    } catch (e) {
      const blocked = MV.parseBlockedDomains(e.message);
      if (blocked.length) {
        f.domains.value = MV.removeDomains(f.domains.value, blocked);
        updateCount();
        say('Removed ' + blocked.length + ' sources that block the search crawler (' + blocked.join(', ') + '). Press Save, then test again.', 'bad');
      } else {
        say(e.message || String(e), 'bad');
      }
    }
  }

  $('form').addEventListener('submit', (e) => { e.preventDefault(); save(); });
  $('test').addEventListener('click', test);
  $('reveal').addEventListener('click', () => {
    const show = f.apiKey.type === 'password';
    f.apiKey.type = show ? 'text' : 'password';
    $('reveal').textContent = show ? 'Hide' : 'Show';
    $('reveal').setAttribute('aria-pressed', String(show));
  });
  $('resetDomains').addEventListener('click', () => {
    f.domains.value = MV.DEFAULT_DOMAINS.join('\n');
    updateCount();
    say('Source list reset. Press Save to keep it.');
  });
  $('clearCache').addEventListener('click', async () => {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => /^mv2?:/.test(k));
    await chrome.storage.local.remove(keys);
    say('Cleared ' + keys.length + ' cached result' + (keys.length === 1 ? '' : 's') + '.', 'good');
  });
  f.domains.addEventListener('input', updateCount);

  load();
})();
