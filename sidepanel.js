(() => {
  'use strict';

  const MV = globalThis.MV;
  const $ = (id) => document.getElementById(id);
  const main = $('main');
  const meta = $('meta');
  const refreshBtn = $('refresh');

  const CACHE_PREFIX = 'mv2:';
  const CACHE_MAX = 60;
  const TIMEOUT_MS = 60000;

  let runCounter = 0;
  let active = null;
  let lastReq = null;
  let lastNonce = null;

  /* ---------- DOM helpers (model text only ever goes through textContent) ---------- */

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  const setMain = (...nodes) => main.replaceChildren(...nodes.flat().filter(Boolean));
  const setMeta = (t) => { meta.textContent = t || ''; };
  const btn = (label, onclick, primary) =>
    h('button', { class: primary ? 'btn primary' : 'btn', type: 'button', onclick, text: label });

  function note(title, body, ...actions) {
    return h('section', { class: 'note' },
      h('h2', { text: title }),
      body ? h('p', { text: body }) : null,
      actions.length ? h('div', { class: 'note-actions' }, actions) : null);
  }

  /* ---------- Views ---------- */

  function showEmpty() {
    setMain(note('Select a film title',
      'Highlight a title on any page, right click, and choose "Movie verdict".'));
    setMeta('');
  }

  function showNoKey() {
    setMain(note('Add your API key',
      'The extension needs an Anthropic API key to search and summarise.',
      btn('Open settings', () => chrome.runtime.openOptionsPage(), true)));
    setMeta('');
  }

  function showError(message, detail) {
    setMain(h('section', { class: 'note error' },
      h('h2', { text: 'Something went wrong' }),
      h('p', { text: message }),
      detail ? h('p', { class: 'detail', text: detail }) : null,
      h('div', { class: 'note-actions' },
        btn('Try again', () => lastReq && run(lastReq, { force: true }), true),
        btn('Settings', () => chrome.runtime.openOptionsPage()))));
    setMeta('');
  }

  function scoreChip(s) {
    const tone = s.norm >= 75 ? 'good' : s.norm >= 50 ? 'mid' : 'bad';
    const inner = [
      h('span', { class: 'score-val', text: s.display }),
      h('span', { class: 'score-label', text: s.label }),
    ];
    return h('li', null, s.url
      ? h('a', { class: 'score tone-' + tone, href: s.url, target: '_blank', rel: 'noopener noreferrer', title: 'Open ' + MV.hostOf(s.url) }, inner)
      : h('div', { class: 'score tone-' + tone }, inner));
  }

  function reviewNodes(r) {
    const nodes = [];
    if (r.film) {
      const sub = [r.film.year, r.film.director].filter(Boolean).join(' · ');
      nodes.push(h('header', { class: 'film' },
        h('h2', { class: 'title', text: r.film.title }),
        sub ? h('span', { class: 'sub', text: sub }) : null));
    }
    const genres = r.genre.split(',').map((g) => g.trim()).filter(Boolean).slice(0, 3);
    if (r.reach || genres.length) {
      nodes.push(h('ul', { class: 'tags', 'aria-label': 'Reach and genre' },
        r.reach ? h('li', { class: 'tag reach', text: r.reach }) : null,
        genres.map((g) => h('li', { class: 'tag', text: g }))));
    }
    if (r.verdict) {
      nodes.push(h('p', { class: 'verdict tone-' + MV.verdictTone(r.scores), text: r.verdict }));
    }
    if (r.scores.length) {
      nodes.push(h('ul', { class: 'scores', 'aria-label': 'Scores' }, r.scores.slice(0, 3).map(scoreChip)));
    }
    const links = MV.moreLinks(r.film);
    if (links.length) {
      nodes.push(h('p', { class: 'more' }, 'More: ', links.flatMap((l, i) => [
        i ? ' · ' : null,
        h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.label }),
      ])));
    }
    return nodes;
  }

  function showReview(review, metaText) {
    setMain(...reviewNodes(review));
    setMeta(metaText);
  }

  function statusText(st, req, review) {
    if (review.film) return 'Finishing';
    if (st.seenUrls.size) return 'Reading ' + st.seenUrls.size + ' results';
    if (st.queries.length) return 'Searching: ' + st.queries[st.queries.length - 1];
    return 'Looking up "' + req.query + '"';
  }

  function paintStream(st, req) {
    const review = MV.parseReview(st.text, false, st.seenHosts);
    const nodes = [h('p', { class: 'status', role: 'status' },
      h('span', { class: 'dot', 'aria-hidden': 'true' }),
      h('span', { text: statusText(st, req, review) }))];
    if (review.film) {
      nodes.push(...reviewNodes(review));
    } else {
      nodes.push(h('div', { class: 'skeleton', 'aria-hidden': 'true' },
        h('i', { style: 'width:55%' }), h('i', { style: 'width:85%' })));
    }
    setMain(...nodes);
  }

  /* ---------- Cache ---------- */

  async function cacheGet(key, days) {
    const k = CACHE_PREFIX + key;
    const got = await chrome.storage.local.get(k);
    const hit = got[k];
    if (!hit || !hit.review) return null;
    if (Date.now() - hit.at > days * 86400000) return null;
    return hit;
  }

  async function cachePut(key, entry) {
    await chrome.storage.local.set({ [CACHE_PREFIX + key]: entry });
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX));
    if (keys.length > CACHE_MAX) {
      keys.sort((a, b) => (all[a].at || 0) - (all[b].at || 0));
      await chrome.storage.local.remove(keys.slice(0, keys.length - CACHE_MAX));
    }
  }

  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const hr = Math.round(m / 60);
    if (hr < 48) return hr + ' h ago';
    return Math.round(hr / 24) + ' d ago';
  }

  /* ---------- API ---------- */

  async function apiError(res) {
    let msg = '';
    try { msg = ((await res.json()).error || {}).message || ''; } catch (e) { /* not JSON */ }
    const friendly = {
      401: 'API key rejected. Check it in settings.',
      403: 'This key is not allowed to do that.',
      429: 'Rate limited. Wait a moment and try again.',
      529: 'Anthropic is overloaded. Try again shortly.',
    }[res.status];
    const err = new Error(friendly || msg || 'Request failed (' + res.status + ')');
    err.detail = friendly && msg ? msg : '';
    return err;
  }

  async function run(req, opts) {
    const { force = false, cacheOnly = false, dropped = null, noThinking = false } = opts || {};
    const myId = ++runCounter;
    lastReq = req;
    refreshBtn.disabled = false;
    if (active) active.abort();
    active = null;

    const settings = await MV.loadSettings(chrome.storage.local);
    if (myId !== runCounter) return;

    const key = MV.normaliseQuery(req.query);
    if (!force && settings.cacheDays > 0) {
      const hit = await cacheGet(key, settings.cacheDays);
      if (myId !== runCounter) return;
      if (hit) {
        showReview(hit.review, ago(hit.at) + ' · cached');
        return;
      }
    }
    if (cacheOnly) { showEmpty(); return; }
    if (!settings.apiKey) { showNoKey(); return; }

    chrome.storage.session.set({ last: req }).catch(() => {});

    const controller = new AbortController();
    active = controller;
    const timer = setTimeout(() => controller.abort('timeout'), TIMEOUT_MS);
    const st = MV.createStreamState();
    const t0 = performance.now();
    let raf = 0;
    setMeta('');
    paintStream(st, req);

    try {
      const res = await fetch(MV.API_URL, {
        method: 'POST',
        headers: MV.headers(settings.apiKey),
        body: JSON.stringify(MV.buildRequest(settings, req, new Date().toISOString().slice(0, 10), { noThinking })),
        signal: controller.signal,
      });
      if (!res.ok) throw await apiError(res);

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      const sse = MV.createSSEParser((ev) => MV.applyEvent(st, ev));
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        sse.push(dec.decode(value, { stream: true }));
        if (st.error) break;
        if (!raf) {
          raf = requestAnimationFrame(() => {
            raf = 0;
            if (myId === runCounter) paintStream(st, req);
          });
        }
      }
      if (raf) cancelAnimationFrame(raf);
      if (myId !== runCounter) return;
      if (st.error) throw new Error(st.error);

      const review = MV.parseReview(st.text, true, st.seenHosts);
      if (review.error && !review.film) {
        setMain(note('Could not match a film', review.error));
        setMeta('');
        return;
      }
      if (!review.film) {
        if (st.stopReason === 'pause_turn') throw new Error('The API paused the search. Press refresh to retry.');
        showError('The model did not return the expected format.', MV.describeStream(st));
        return;
      }

      const n = st.queries.length;
      const ms = performance.now() - t0;
      const dropNote = dropped
        ? ' · removed ' + dropped.length + ' blocked source' + (dropped.length === 1 ? '' : 's')
        : '';
      showReview(review,
        settings.model + ' · ' + n + ' search' + (n === 1 ? '' : 'es') + ' · ' + (ms / 1000).toFixed(1) + 's' + dropNote);
      if (settings.cacheDays > 0) await cachePut(key, { at: Date.now(), review });
    } catch (e) {
      if (raf) cancelAnimationFrame(raf);
      if (myId !== runCounter) return;
      // A model that rejects the "thinking" parameter gets one retry without it.
      if (!noThinking && typeof e !== 'string' && /thinking/i.test(e.message || '')) {
        return run(req, { force: true, dropped, noThinking: true });
      }
      const blocked = typeof e === 'string' ? [] : MV.parseBlockedDomains(e.message);
      if (blocked.length && !dropped) {
        const kept = MV.removeDomains(settings.domains, blocked);
        if (kept) {
          await chrome.storage.local.set({ domains: kept });
          return run(req, { force: true, dropped: blocked, noThinking });
        }
      }
      if (e === 'timeout') showError('The lookup timed out after 60 seconds.');
      else showError(e.message || String(e), e.detail);
    } finally {
      clearTimeout(timer);
      if (active === controller) active = null;
    }
  }

  /* ---------- Wiring ---------- */

  function handlePending(p) {
    if (!p || p.nonce === lastNonce) return;
    lastNonce = p.nonce;
    run({ query: p.query, pageTitle: p.pageTitle, host: p.host });
  }

  refreshBtn.addEventListener('click', () => lastReq && run(lastReq, { force: true }));
  $('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.pending) handlePending(changes.pending.newValue);
  });

  (async () => {
    const { pending, last } = await chrome.storage.session.get(['pending', 'last']);
    if (pending && Date.now() - pending.at < 15000) handlePending(pending);
    else if (last) run(last, { cacheOnly: true });
    else showEmpty();
  })();
})();
