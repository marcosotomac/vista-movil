const SIM = chrome.runtime.getURL('simulator.html');
const SCRIPT_ID = 'vm-inject';

const NETWORK = {
  none: null,
  '4g': { offline: false, latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 },
  '3g-fast': { offline: false, latency: 563, downloadThroughput: (1.44 * 1024 * 1024) / 8, uploadThroughput: (0.675 * 1024 * 1024) / 8 },
  '3g-slow': { offline: false, latency: 2000, downloadThroughput: (0.4 * 1024 * 1024) / 8, uploadThroughput: (0.4 * 1024 * 1024) / 8 },
  offline: { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 },
};

// Cola simple para que las operaciones sobre reglas y scripts no se pisen
let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn, fn));

function openSim(url, tab) {
  const ok = url && /^(https?|file):/i.test(url);
  chrome.tabs.create({
    url: SIM + (ok ? '?url=' + encodeURIComponent(url) : ''),
    index: tab ? tab.index + 1 : undefined,
    openerTabId: tab?.id,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'vm-page', title: 'Abrir esta página en Vista Móvil', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'vm-link', title: 'Abrir enlace en Vista Móvil', contexts: ['link'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  openSim(info.menuItemId === 'vm-link' ? info.linkUrl : info.pageUrl, tab);
});

chrome.action.onClicked.addListener((tab) => openSim(tab.url, tab));

function ensureScripts() {
  return serial(async () => {
    const found = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
    if (found.length) return;
    await chrome.scripting.registerContentScripts([{
      id: SCRIPT_ID,
      js: ['inject.js'],
      matches: ['<all_urls>'],
      allFrames: true,
      runAt: 'document_start',
      world: 'MAIN',
      persistAcrossSessions: false,
    }]);
  });
}

function setRules(tabId, ua, os, lang) {
  return serial(async () => {
    const existing = await chrome.declarativeNetRequest.getSessionRules();
    const removeRuleIds = existing.filter((r) => r.condition.tabIds?.includes(tabId)).map((r) => r.id);
    const used = new Set(existing.map((r) => r.id));
    const ids = [];
    for (let i = 1; ids.length < 2; i++) if (!used.has(i)) ids.push(i);

    const hints = !ua ? [] : os === 'android' || os === 'windows'
      ? [
          { header: 'sec-ch-ua-mobile', operation: 'set', value: ua.includes('Mobile') ? '?1' : '?0' },
          { header: 'sec-ch-ua-platform', operation: 'set', value: os === 'windows' ? '"Windows"' : '"Android"' },
          ...['sec-ch-ua-platform-version', 'sec-ch-ua-full-version-list', 'sec-ch-ua-model', 'sec-ch-ua-arch', 'sec-ch-ua-bitness']
            .map((header) => ({ header, operation: 'remove' })),
        ]
      : ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-ch-ua-platform-version', 'sec-ch-ua-full-version-list', 'sec-ch-ua-model', 'sec-ch-ua-arch', 'sec-ch-ua-bitness']
          .map((header) => ({ header, operation: 'remove' }));

    const requestHeaders = [...hints];
    if (ua) requestHeaders.push({ header: 'user-agent', operation: 'set', value: ua });
    if (lang) requestHeaders.push({ header: 'accept-language', operation: 'set', value: `${lang},${lang.split('-')[0]};q=0.9` });
    const addRules = [
        {
          id: ids[0],
          priority: 1,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [
              { header: 'x-frame-options', operation: 'remove' },
              { header: 'content-security-policy', operation: 'remove' },
            ],
          },
          condition: { tabIds: [tabId], resourceTypes: ['sub_frame'] },
        },
    ];
    if (requestHeaders.length) {
      addRules.push({
        id: ids[1],
        priority: 1,
        action: { type: 'modifyHeaders', requestHeaders },
        condition: {
          tabIds: [tabId],
          resourceTypes: ['sub_frame', 'script', 'stylesheet', 'image', 'font', 'media', 'xmlhttprequest', 'websocket', 'ping', 'other'],
        },
      });
    }
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });
  });
}

function clearRules(tabId) {
  return serial(async () => {
    const existing = await chrome.declarativeNetRequest.getSessionRules();
    const removeRuleIds = existing.filter((r) => r.condition.tabIds?.includes(tabId)).map((r) => r.id);
    if (removeRuleIds.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds });
  });
}

async function onSimTabGone(tabId) {
  await clearRules(tabId);
  await serial(async () => {
    const ctx = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
    const alive = ctx.some((c) => c.tabId !== tabId && c.documentUrl?.startsWith(SIM));
    if (alive) return;
    const found = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
    if (found.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  });
}

chrome.tabs.onRemoved.addListener((tabId) => { onSimTabGone(tabId); });
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url && !info.url.startsWith(SIM)) onSimTabGone(tabId);
});

async function openPrecise(p) {
  const scale = Math.min(1, (p.availH - 130) / p.vh, (p.availW - 40) / p.vw);
  const w = Math.round(p.vw * scale);
  const h = Math.round(p.vh * scale);
  const win = await chrome.windows.create({ url: 'about:blank', type: 'popup', width: w + 16, height: h + 90, focused: true });
  const tabId = win.tabs[0].id;
  const target = { tabId };
  let attached = false;
  try {
    await chrome.debugger.attach(target, '1.3');
    attached = true;
    const send = (method, params) => chrome.debugger.sendCommand(target, method, params);

    // Ajusta la ventana para que el área de la página mida exactamente el viewport escalado
    try {
      const r = await send('Runtime.evaluate', { expression: '[innerWidth, innerHeight]', returnByValue: true });
      const [iw, ih] = r.result.value;
      const cur = await chrome.windows.get(win.id);
      await chrome.windows.update(win.id, { width: cur.width + (w - iw), height: cur.height + (h - ih) });
    } catch {}

    await send('Emulation.setDeviceMetricsOverride', {
      width: p.vw,
      height: p.vh,
      deviceScaleFactor: p.dpr,
      mobile: p.mobile,
      scale,
      screenWidth: p.sw,
      screenHeight: p.sh,
      screenOrientation: { type: p.sw > p.sh ? 'landscapePrimary' : 'portraitPrimary', angle: p.land ? 90 : 0 },
    });
    if (p.env?.fold) {
      // Plegables: postura y pliegue reales, así también responden las media queries CSS
      // (device-posture, horizontal/vertical-viewport-segments)
      try { await send('Emulation.setDevicePostureOverride', { posture: { type: p.env.posture } }); } catch {}
      const seg = p.env.segs;
      if (seg) {
        const vertical = seg[0][1] === seg[1][1];
        try {
          await send('Emulation.setDisplayFeaturesOverride', {
            features: [{ orientation: vertical ? 'vertical' : 'horizontal', offset: vertical ? seg[1][0] : seg[1][1], maskLength: 0 }],
          });
        } catch {}
      }
    }
    if (p.touchDevice) {
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      if (p.touch) await send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
    }
    await send('Network.enable');
    const ua = { userAgent: p.ua || navigator.userAgent, platform: p.platform || '' };
    if (p.lang) {
      ua.acceptLanguage = `${p.lang},${p.lang.split('-')[0]};q=0.9`;
      try { await send('Emulation.setLocaleOverride', { locale: p.lang.replace('-', '_') }); } catch {}
    }
    if (p.tz) { try { await send('Emulation.setTimezoneOverride', { timezoneId: p.tz }); } catch {} }
    if (p.vision && p.vision !== 'none') { try { await send('Emulation.setEmulatedVisionDeficiency', { type: p.vision }); } catch {} }
    if (p.geo) {
      await send('Emulation.setGeolocationOverride', { latitude: p.geo.lat, longitude: p.geo.lng, accuracy: 12 });
      try {
        await chrome.debugger.sendCommand(target, 'Browser.grantPermissions', { permissions: ['geolocation'], origin: new URL(p.url).origin });
      } catch {}
    }
    if (p.uaData) {
      ua.userAgentMetadata = {
        brands: p.uaData.brands,
        fullVersionList: p.uaData.brands.map((b) => ({ brand: b.brand, version: b.brand.startsWith('Not') ? b.version + '.0.0.0' : p.uaData.fullVersion })),
        fullVersion: p.uaData.fullVersion,
        platform: p.uaData.platform,
        platformVersion: p.uaData.platformVersion,
        architecture: '',
        model: p.uaData.model,
        mobile: p.uaData.mobile,
      };
    }
    if (p.ua || p.lang) await send('Network.setUserAgentOverride', ua);
    if (p.scheme && p.scheme !== 'auto') {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: p.scheme }] });
    }
    const net = NETWORK[p.net];
    if (net) await send('Network.emulateNetworkConditions', net);
    if (p.cpu > 1) await send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
    await send('Page.navigate', { url: p.url });
  } catch (err) {
    if (attached) await chrome.debugger.detach(target).catch(() => {});
    await chrome.windows.remove(win.id).catch(() => {});
    throw err;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabId = sender.tab?.id;
  const run = async () => {
    switch (msg.type) {
      case 'ensure': return ensureScripts();
      case 'rules': return setRules(tabId, msg.ua, msg.os, msg.lang);
      case 'precise': return openPrecise(msg.p);
    }
  };
  run().then(() => reply({ ok: true }), (e) => reply({ error: String(e?.message || e) }));
  return true;
});
