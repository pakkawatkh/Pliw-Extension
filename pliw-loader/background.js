const DEFAULT_SETTINGS = {
  bridgePort: 47821,
  floatingButtonEnabled: true,
  interceptDownloadsEnabled: true,
  minInterceptBytes: 5 * 1024 * 1024, // 5 MB
  language: "th"
};

const MEDIA_HOSTS = [
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "facebook.com",
  "fb.watch",
  "x.com",
  "twitter.com",
  "instagram.com",
  "vimeo.com",
  "soundcloud.com",
  "bilibili.com",
  "twitch.tv",
  "dailymotion.com",
  "reddit.com"
];

const MEDIA_EXT_RE = /\.(mp4|webm|m3u8|mpd|mp3|m4a|flv|mov|mkv|ogg|opus)(\?|$)/i;

// Per-tab detected media list: Map<tabId, Array<MediaItem>>
const tabMediaMap = new Map();
// Recent request headers by requestId
const requestHeadersMap = new Map();
// Pre-fetched probe cache: Map<url, { data, fetchedAt }> (10-min TTL)
const probeCache = new Map();
// In-flight probe deduplication: Map<url, Promise>
const inFlightProbes = new Map();
const PROBE_CACHE_TTL_MS = 10 * 60 * 1000;

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

function isKnownMediaSite(urlString) {
  try {
    const host = new URL(urlString).hostname.toLowerCase();
    return MEDIA_HOSTS.some((h) => host === h || host.endsWith("." + h));
  } catch {
    return false;
  }
}

async function checkBridgeHealth(port, timeoutMs = 300) {
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/v1/health`, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

async function collectTransientCookies(urlString) {
  try {
    const raw = await chrome.cookies.getAll({ url: urlString });
    return raw.map((c) => ({
      domain: c.domain,
      path: c.path || "/",
      secure: Boolean(c.secure),
      expirationDate: c.expirationDate || 0,
      name: c.name,
      value: c.value
    }));
  } catch {
    return [];
  }
}

async function probeWithPliwLoader(payload) {
  const targetUrl = payload.url;
  const cached = probeCache.get(targetUrl);
  if (cached && Date.now() - cached.fetchedAt < PROBE_CACHE_TTL_MS) {
    return { ok: true, data: cached.data, cached: true };
  }

  if (inFlightProbes.has(targetUrl)) {
    return await inFlightProbes.get(targetUrl);
  }

  const promise = (async () => {
    const settings = await getSettings();
    const health = await checkBridgeHealth(settings.bridgePort, 600);
    if (!health) {
      return { ok: false, error: "OFFLINE" };
    }

    const cookies = await collectTransientCookies(payload.pageUrl || targetUrl);
    try {
      const resp = await fetch(`http://127.0.0.1:${settings.bridgePort}/v1/probe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          mode: payload.mode || "auto",
          headers: payload.headers || {},
          cookies
        }),
        signal: AbortSignal.timeout(25000)
      });
      const data = await resp.json();
      if (!resp.ok) {
        return { ok: false, error: data.error || `HTTP_${resp.status}` };
      }
      probeCache.set(targetUrl, { data, fetchedAt: Date.now() });
      if (probeCache.size > 50) {
        const oldestKey = probeCache.keys().next().value;
        probeCache.delete(oldestKey);
      }
      return { ok: true, data, cached: false };
    } catch (err) {
      return { ok: false, error: err.message || "PROBE_FAILED" };
    } finally {
      inFlightProbes.delete(targetUrl);
    }
  })();

  inFlightProbes.set(targetUrl, promise);
  return await promise;
}

async function sendToPliwLoader(payload) {
  const settings = await getSettings();
  const health = await checkBridgeHealth(settings.bridgePort, 600);
  if (!health) {
    return { ok: false, error: "OFFLINE" };
  }

  const targetUrl = payload.url;
  const cookies = await collectTransientCookies(payload.pageUrl || targetUrl);

  try {
    const resp = await fetch(`http://127.0.0.1:${settings.bridgePort}/v1/enqueue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: targetUrl,
        title: payload.title || null,
        filename: payload.filename || null,
        mode: payload.mode || "auto",
        formatId: payload.formatId || null,
        audioFormat: payload.audioFormat || null,
        headers: payload.headers || {},
        cookies,
        pageUrl: payload.pageUrl || null,
        promptUser: payload.promptUser !== undefined ? Boolean(payload.promptUser) : undefined
      }),
      signal: AbortSignal.timeout(3000)
    });
    if (!resp.ok) {
      return { ok: false, error: `HTTP_${resp.status}` };
    }
    const data = await resp.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message || "NETWORK_ERROR" };
  }
}

// Capture Referer & User-Agent for media requests
chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const headers = {};
    for (const h of details.requestHeaders || []) {
      const lower = h.name.toLowerCase();
      if (lower === "referer" || lower === "user-agent") {
        headers[h.name] = h.value;
      }
    }
    requestHeadersMap.set(details.requestId, headers);
    if (requestHeadersMap.size > 500) {
      const firstKey = requestHeadersMap.keys().next().value;
      requestHeadersMap.delete(firstKey);
    }
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["requestHeaders"]
);

// Sniff media streams from response headers
chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0) return;
    if (details.url.startsWith("http://127.0.0.1")) return;

    const headers = details.responseHeaders || [];
    let contentType = "";
    let contentLength = 0;

    for (const h of headers) {
      const lower = h.name.toLowerCase();
      if (lower === "content-type") contentType = (h.value || "").toLowerCase();
      if (lower === "content-length") contentLength = parseInt(h.value || "0", 10) || 0;
    }

    const isMediaType =
      contentType.startsWith("video/") ||
      contentType.startsWith("audio/") ||
      contentType.includes("mpegurl") ||
      contentType.includes("dash+xml");
    const isMediaExt = MEDIA_EXT_RE.test(details.url);

    if (!isMediaType && !isMediaExt) return;
    // Skip tiny tracking/segment chunks (< 50 KB) unless it's an m3u8/mpd manifest
    const isManifest = details.url.includes(".m3u8") || details.url.includes(".mpd") || contentType.includes("mpegurl");
    if (!isManifest && contentLength > 0 && contentLength < 50 * 1024) return;

    const reqHeaders = requestHeadersMap.get(details.requestId) || {};
    const list = tabMediaMap.get(details.tabId) || [];
    if (list.some((item) => item.url === details.url)) return;

    const mode = contentType.startsWith("audio/") || /\.(mp3|m4a|ogg|opus)(\?|$)/i.test(details.url) ? "audio" : "video";
    let label = "Media Stream";
    try {
      const u = new URL(details.url);
      const last = u.pathname.split("/").filter(Boolean).pop() || u.hostname;
      label = decodeURIComponent(last).slice(0, 60);
    } catch {}

    list.unshift({
      url: details.url,
      label,
      contentType,
      contentLength,
      mode,
      headers: reqHeaders,
      detectedAt: Date.now()
    });
    tabMediaMap.set(details.tabId, list.slice(0, 20));
    updateTabBadge(details.tabId);
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["responseHeaders"]
);

function updateTabBadge(tabId) {
  const list = tabMediaMap.get(tabId) || [];
  const text = list.length > 0 ? String(list.length) : "";
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#007AFF" }).catch(() => {});
}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabMediaMap.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    tabMediaMap.delete(tabId);
    updateTabBadge(tabId);
  }
});

// Intercept large browser downloads when PliwLoader desktop app is reachable (300ms timeout)
chrome.downloads.onCreated.addListener(async (downloadItem) => {
  try {
    if (!downloadItem.url || !downloadItem.url.startsWith("http")) return;
    if (downloadItem.url.startsWith("http://127.0.0.1")) return;

    const settings = await getSettings();
    if (!settings.interceptDownloadsEnabled) return;

    const size = downloadItem.fileSize || downloadItem.totalBytes || 0;
    if (size > 0 && size < settings.minInterceptBytes) return;

    const health = await checkBridgeHealth(settings.bridgePort, 300);
    if (!health) return; // Desktop app offline -> let Chrome proceed undisturbed

    const handoff = await sendToPliwLoader({
      url: downloadItem.finalUrl || downloadItem.url,
      filename: downloadItem.filename ? downloadItem.filename.split("/").pop() : null,
      mode: "file",
      headers: downloadItem.referrer ? { Referer: downloadItem.referrer } : {},
      pageUrl: downloadItem.referrer || downloadItem.url
    });

    if (handoff.ok) {
      await chrome.downloads.cancel(downloadItem.id);
      await chrome.downloads.erase({ id: downloadItem.id });
    }
  } catch {
    // Never break Chrome's built-in download on any unexpected error
  }
});

// Message router for content.js and popup.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case "GET_TAB_MEDIA": {
        const tabId = message.tabId ?? sender.tab?.id;
        const tabUrl = message.tabUrl ?? sender.tab?.url ?? "";
        const tabTitle = message.tabTitle ?? sender.tab?.title ?? "";
        const settings = await getSettings();
        const sniffed = tabId != null ? tabMediaMap.get(tabId) || [] : [];
        const isKnownSite = isKnownMediaSite(tabUrl);
        sendResponse({
          ok: true,
          settings,
          isKnownSite,
          tabUrl,
          tabTitle,
          media: sniffed
        });
        break;
      }

      case "CHECK_HEALTH": {
        const settings = await getSettings();
        const health = await checkBridgeHealth(settings.bridgePort, 500);
        sendResponse({ ok: Boolean(health), health, settings });
        break;
      }

      case "PREFETCH_PROBE": {
        // Fire-and-forget proactive background probe & cache
        if (message.payload?.url) {
          probeWithPliwLoader(message.payload).then((res) => sendResponse(res));
        } else {
          sendResponse({ ok: false });
        }
        break;
      }

      case "PROBE_WITH_PLIWLOADER": {
        const res = await probeWithPliwLoader(message.payload);
        sendResponse(res);
        break;
      }

      case "SEND_TO_PLIWLOADER": {
        const res = await sendToPliwLoader(message.payload);
        sendResponse(res);
        break;
      }

      case "UPDATE_SETTINGS": {
        await chrome.storage.local.set(message.settings || {});
        const updated = await getSettings();
        sendResponse({ ok: true, settings: updated });
        break;
      }

      default:
        sendResponse({ ok: false, error: "UNKNOWN_MESSAGE" });
    }
  })();
  return true;
});
