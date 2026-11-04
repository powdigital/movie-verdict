const MENU_ID = 'movie-verdict';

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Movie verdict for “%s”',
      contexts: ['selection'],
    });
  });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab || tab.id == null) return;

  // sidePanel.open must run inside the user gesture, so it goes before anything async.
  chrome.sidePanel.open({ tabId: tab.id }).catch((e) => console.error('sidePanel.open failed', e));

  const query = (info.selectionText || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!query) return;

  let host = '';
  try {
    host = new URL(info.pageUrl || tab.url).hostname.replace(/^www\./, '');
  } catch (e) { /* no host context */ }

  chrome.storage.session.set({
    pending: {
      query,
      pageTitle: (tab.title || '').slice(0, 160),
      host,
      at: Date.now(),
      nonce: Date.now() + '-' + Math.random().toString(36).slice(2),
    },
  });
});
