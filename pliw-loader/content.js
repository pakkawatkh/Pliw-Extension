(() => {
  if (window.__pliwLoaderInjected) return;
  window.__pliwLoaderInjected = true;

  let dismissedOnPage = false;
  let settings = { floatingButtonEnabled: true, language: "th" };
  let isKnownSite = false;
  let sniffedMedia = [];
  let hostEl = null;
  let shadow = null;
  let modalHost = null;
  let menuOpen = false;
  let activeMediaEl = null;

  const t = (th, en) => (settings.language === "en" ? en : th);

  let lastPrefetchedUrl = "";
  let cachedProbeData = null;
  let isProbeLoading = false;

  function shouldPrefetchCurrentPage() {
    if (!isKnownSite) return false;
    try {
      const u = new URL(location.href);
      // Avoid prefetching YouTube/TikTok homepages; target actual video/watch/shorts/reel/status pages
      if (u.hostname.includes("youtube.com")) {
        return u.pathname === "/watch" || u.pathname.startsWith("/shorts/") || u.pathname.startsWith("/live/");
      }
      if (u.hostname.includes("tiktok.com")) {
        return u.pathname.includes("/video/") || u.pathname.includes("/photo/");
      }
      return u.pathname.length > 1;
    } catch {
      return false;
    }
  }

  function triggerBackgroundPrefetch(force = false) {
    if (!shouldPrefetchCurrentPage()) return;
    if (!force && lastPrefetchedUrl === location.href && (cachedProbeData || isProbeLoading)) return;
    lastPrefetchedUrl = location.href;
    isProbeLoading = true;
    if (menuOpen) renderDropdown();

    const targetUrl = location.href;
    chrome.runtime.sendMessage({
      type: "PREFETCH_PROBE",
      payload: {
        url: targetUrl,
        title: document.title,
        mode: "video",
        pageUrl: targetUrl,
        headers: { Referer: targetUrl }
      }
    }, (resp) => {
      void chrome.runtime.lastError;
      if (location.href !== targetUrl) return;
      isProbeLoading = false;
      if (resp && resp.ok && resp.data) {
        cachedProbeData = resp.data;
      }
      renderDropdown();
    });
  }

  function refreshTabMedia() {
    chrome.runtime.sendMessage(
      { type: "GET_TAB_MEDIA", tabUrl: location.href, tabTitle: document.title },
      (resp) => {
        if (chrome.runtime.lastError || !resp || !resp.ok) return;
        settings = resp.settings || settings;
        isKnownSite = Boolean(resp.isKnownSite);
        sniffedMedia = resp.media || [];
        if (settings.floatingButtonEnabled && !dismissedOnPage && (isKnownSite || sniffedMedia.length > 0 || document.querySelector("video, audio"))) {
          ensureFloatingPill();
          renderDropdown();
          repositionAboveVideo();
          triggerBackgroundPrefetch();
        }
      }
    );
  }

  function repositionAboveVideo() {
    if (!hostEl) return;
    const media = activeMediaEl || document.querySelector("video");
    if (!media) return;
    const rect = media.getBoundingClientRect();
    if (rect.width >= 160 && rect.height >= 90 && rect.bottom > 0 && rect.top < window.innerHeight) {
      // Dock cleanly ABOVE the top edge of the video so it never covers video content
      const pillHeight = 32;
      const topPos = Math.max(6, Math.round(rect.top - pillHeight - 6));
      const rightPos = Math.max(10, Math.round(window.innerWidth - rect.right));
      hostEl.style.top = `${topPos}px`;
      hostEl.style.right = `${rightPos}px`;
    }
  }

  function ensureFloatingPill() {
    if (hostEl || dismissedOnPage || !settings.floatingButtonEnabled) return;

    hostEl = document.createElement("div");
    hostEl.id = "pliwloader-floating-host";
    hostEl.style.cssText = "position:fixed;top:10px;right:14px;z-index:2147483646;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif;";
    shadow = hostEl.attachShadow({ mode: "closed" });

    shadow.innerHTML = `
      <style>
        .wrap { position: relative; display: flex; flex-direction: column; align-items: flex-end; }
        .pill {
          display: inline-flex; align-items: center; gap: 6px;
          background: rgba(18, 22, 32, 0.92); color: #fff;
          border: 1px solid rgba(255,255,255,0.2); border-radius: 999px;
          padding: 5px 11px; font-size: 12px; font-weight: 600;
          box-shadow: 0 4px 16px rgba(0,0,0,0.32); backdrop-filter: blur(10px);
          cursor: pointer; user-select: none; transition: transform 0.15s ease, background 0.15s ease;
        }
        .pill:hover { background: rgba(0, 122, 255, 0.96); transform: translateY(-1px); }
        .dot { width: 7px; height: 7px; border-radius: 50%; background: #34C759; }
        .close {
          margin-left: 2px; opacity: 0.65; font-size: 13px; padding: 0 3px;
          border-radius: 50%; cursor: pointer;
        }
        .close:hover { opacity: 1; background: rgba(255,255,255,0.2); }
        .menu {
          margin-top: 6px; width: 260px; background: rgba(20, 24, 34, 0.96);
          color: #f5f7fa; border: 1px solid rgba(255,255,255,0.14);
          border-radius: 12px; padding: 6px; box-shadow: 0 12px 32px rgba(0,0,0,0.45);
          backdrop-filter: blur(14px); display: none;
        }
        .menu.open { display: block; }
        .item {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          width: 100%; background: transparent; border: none; color: inherit;
          padding: 8px 10px; border-radius: 8px; text-align: left;
          font-size: 12px; cursor: pointer;
        }
        .item:hover { background: rgba(255,255,255,0.12); }
        .badge {
          font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 999px;
          background: rgba(0,122,255,0.25); color: #66B2FF; flex-shrink: 0;
        }
        .sep { height: 1px; background: rgba(255,255,255,0.1); margin: 4px 6px; }
        .toast {
          margin-top: 6px; padding: 6px 10px; border-radius: 8px; font-size: 11px;
          background: rgba(20,24,34,0.95); color: #fff; border: 1px solid rgba(255,255,255,0.15);
          display: none;
        }
        .toast.show { display: block; }
      </style>
      <div class="wrap">
        <div class="pill" id="pliw-pill">
          <span class="dot"></span>
          <span id="pliw-label"></span>
          <span class="close" id="pliw-close" title="Hide">×</span>
        </div>
        <div class="menu" id="pliw-menu"></div>
        <div class="toast" id="pliw-toast"></div>
      </div>
    `;

    shadow.getElementById("pliw-label").textContent = `PliwLoader • ${t("ดาวน์โหลด", "Download")}`;

    shadow.getElementById("pliw-pill").addEventListener("click", (e) => {
      if (e.target.id === "pliw-close") return;
      menuOpen = !menuOpen;
      shadow.getElementById("pliw-menu").classList.toggle("open", menuOpen);
      if (menuOpen) {
        renderDropdown();
        refreshTabMedia();
        if (!cachedProbeData && !isProbeLoading) {
          triggerBackgroundPrefetch(true);
        }
      }
    });

    shadow.getElementById("pliw-close").addEventListener("click", (e) => {
      e.stopPropagation();
      dismissedOnPage = true;
      hostEl?.remove();
      hostEl = null;
    });

    document.documentElement.appendChild(hostEl);
  }

  function showToast(text) {
    if (!shadow) return;
    const toast = shadow.getElementById("pliw-toast");
    toast.textContent = text;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 2800);
  }

  // In-page IDM-style Popup Dialog (stays right inside the browser tab, no app window switch!)
  function openInPageDownloadPopup(payload) {
    menuOpen = false;
    shadow?.getElementById("pliw-menu")?.classList.remove("open");

    modalHost?.remove();
    modalHost = document.createElement("div");
    modalHost.id = "pliwloader-modal-host";
    modalHost.style.cssText = "position:fixed;inset:0;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif;";
    const mShadow = modalHost.attachShadow({ mode: "closed" });

    mShadow.innerHTML = `
      <style>
        .backdrop {
          position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45);
          display: flex; align-items: center; justify-content: center;
          backdrop-filter: blur(3px);
        }
        .dialog {
          width: 440px; max-width: calc(100vw - 24px);
          background: #1c1f26; color: #f3f6fb;
          border: 1px solid rgba(255,255,255,0.16); border-radius: 14px;
          padding: 18px; box-shadow: 0 20px 50px rgba(0,0,0,0.55);
          display: flex; flex-direction: column; gap: 12px;
        }
        .head { display: flex; align-items: center; justify-content: space-between; }
        .title { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 700; }
        .icon {
          width: 22px; height: 22px; border-radius: 50%; background: #007AFF;
          display: inline-flex; align-items: center; justify-content: center; font-size: 12px;
        }
        .xbtn { background: none; border: none; color: #94a3b8; font-size: 18px; cursor: pointer; }
        .xbtn:hover { color: #fff; }
        label { display: block; font-size: 11px; color: #94a3b8; margin-bottom: 4px; font-weight: 600; }
        input, select {
          width: 100%; box-sizing: border-box; background: #12151b; color: #fff;
          border: 1px solid rgba(255,255,255,0.16); border-radius: 8px;
          padding: 8px 10px; font-size: 13px; outline: none;
        }
        input:focus, select:focus { border-color: #007AFF; }
        .status { font-size: 12px; color: #66B2FF; }
        .status.err { color: #FF9F0A; }
        .path-hint { font-size: 11px; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
        .btn {
          border: none; border-radius: 8px; padding: 8px 14px; font-size: 13px;
          font-weight: 600; cursor: pointer;
        }
        .btn-cancel { background: rgba(255,255,255,0.12); color: #fff; }
        .btn-cancel:hover { background: rgba(255,255,255,0.18); }
        .btn-start { background: #007AFF; color: #fff; }
        .btn-start:hover { background: #1a88ff; }
        .btn-start:disabled { opacity: 0.5; cursor: not-allowed; }
      </style>
      <div class="backdrop" id="backdrop">
        <div class="dialog">
          <div class="head">
            <div class="title"><span class="icon">↓</span><span>${t("ดาวน์โหลดด้วย PliwLoader", "Download with PliwLoader")}</span></div>
            <button class="xbtn" id="close-x">×</button>
          </div>
          <div class="status" id="probe-status">${t("กำลังดึงความละเอียดวิดีโอ...", "Fetching available qualities...")}</div>
          <div>
            <label>${t("ชื่อไฟล์", "Filename")}</label>
            <input type="text" id="inp-name" value="" />
          </div>
          <div id="fmt-wrap">
            <label>${t("ความละเอียด / รูปแบบ", "Quality / Format")}</label>
            <select id="sel-fmt">
              <option value="bestvideo+bestaudio/best">${t("คุณภาพสูงสุดอัตโนมัติ (Best)", "Best Quality (Auto)")}</option>
              <option value="audio-mp3">${t("เฉพาะเสียง (MP3)", "Audio Only (MP3)")}</option>
            </select>
          </div>
          <div class="path-hint" id="dest-hint"></div>
          <div class="foot">
            <button class="btn btn-cancel" id="btn-cancel">${t("ยกเลิก", "Cancel")}</button>
            <button class="btn btn-start" id="btn-start">${t("เริ่มดาวน์โหลด", "Start Download")}</button>
          </div>
        </div>
      </div>
    `;

    const closeModal = () => {
      modalHost?.remove();
      modalHost = null;
    };

    mShadow.getElementById("close-x").addEventListener("click", closeModal);
    mShadow.getElementById("btn-cancel").addEventListener("click", closeModal);
    mShadow.getElementById("backdrop").addEventListener("click", (e) => {
      if (e.target.id === "backdrop") closeModal();
    });

    const inpName = mShadow.getElementById("inp-name");
    const selFmt = mShadow.getElementById("sel-fmt");
    const statusEl = mShadow.getElementById("probe-status");
    const destHint = mShadow.getElementById("dest-hint");
    const btnStart = mShadow.getElementById("btn-start");

    inpName.value = payload.title || "";
    if (payload.mode === "audio") {
      selFmt.value = "audio-mp3";
    }

    // Probe via PliwLoader desktop bridge to populate real resolutions (4K/1080p/720p/MP3)
    chrome.runtime.sendMessage({ type: "PROBE_WITH_PLIWLOADER", payload }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        statusEl.className = "status err";
        statusEl.textContent = resp?.error === "OFFLINE"
          ? t("ไม่พบแอป PliwLoader — กรุณาเปิด PliwLoader บน Mac", "PliwLoader desktop app is offline")
          : (resp?.error || t("ไม่สามารถดึงรายการความละเอียดได้ (ยังกดเริ่มโหลดอัตโนมัติได้)", "Could not fetch formats (you can still download)"));
        return;
      }
      const d = resp.data || {};
      if (d.filename) inpName.value = d.filename;
      if (d.destinationDir) destHint.textContent = `${t("บันทึกที่:", "Save to:")} ${d.destinationDir}`;

      if (Array.isArray(d.formats) && d.formats.length > 0) {
        selFmt.innerHTML = "";
        for (const f of d.formats) {
          const opt = document.createElement("option");
          opt.value = f.id;
          const sizeStr = f.fileSizeBytes ? ` (~${(f.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB)` : "";
          opt.textContent = `${f.label}${sizeStr}`;
          selFmt.appendChild(opt);
        }
        if (payload.mode === "audio") {
          selFmt.value = "audio-mp3";
        }
        statusEl.textContent = t(`พบ ${d.formats.length} รูปแบบ — เลือกความละเอียดแล้วกดเริ่มโหลดได้เลย`, `Found ${d.formats.length} formats — pick quality and start`);
      } else {
        statusEl.textContent = t("พร้อมดาวน์โหลดแล้ว", "Ready to download");
      }
    });

    btnStart.addEventListener("click", () => {
      btnStart.disabled = true;
      const chosenFmt = selFmt.value;
      const isAudio = chosenFmt === "audio-mp3" || chosenFmt === "audio-m4a";
      const finalPayload = {
        ...payload,
        filename: inpName.value.trim() || payload.title || null,
        mode: isAudio ? "audio" : (payload.mode === "file" ? "file" : "video"),
        formatId: payload.mode === "file" ? null : chosenFmt,
        audioFormat: chosenFmt === "audio-m4a" ? "m4a" : (isAudio ? "mp3" : null),
        promptUser: false // Start directly in background without switching app window!
      };

      chrome.runtime.sendMessage({ type: "SEND_TO_PLIWLOADER", payload: finalPayload }, (resp) => {
        closeModal();
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          showToast(t("แอป PliwLoader ยังไม่เปิดอยู่บน Mac", "PliwLoader desktop app is offline"));
        } else {
          showToast(t("เริ่มดาวน์โหลดเบื้องหลังใน PliwLoader แล้ว!", "Downloading in PliwLoader background!"));
        }
      });
    });

    document.documentElement.appendChild(modalHost);
  }

  function startImmediateDownload(payload) {
    menuOpen = false;
    shadow?.getElementById("pliw-menu")?.classList.remove("open");
    chrome.runtime.sendMessage(
      { type: "SEND_TO_PLIWLOADER", payload: { ...payload, promptUser: true } },
      (resp) => {
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          showToast(t("แอป PliwLoader ยังไม่เปิดอยู่บน Mac", "PliwLoader desktop app is offline"));
        } else {
          showToast(t("เปิดหน้าต่างเลือกโฟลเดอร์ PliwLoader แล้ว", "Opened PliwLoader confirmation window"));
        }
      }
    );
  }

  function renderDropdown() {
    if (!shadow) return;
    const menu = shadow.getElementById("pliw-menu");
    menu.innerHTML = "";

    const addButton = (label, badge, onClick) => {
      const btn = document.createElement("button");
      btn.className = "item";
      btn.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${label}</span><span class="badge">${badge}</span>`;
      btn.addEventListener("click", onClick);
      menu.appendChild(btn);
    };

    const formats = cachedProbeData?.formats || [];
    if (formats.length > 0) {
      // Show EVERY available resolution & audio format directly in the IDM dropdown!
      for (const f of formats) {
        const isAudio = Boolean(f.isAudioOnly || f.id === "audio-mp3" || f.id === "audio-m4a");
        const sizeBadge = f.fileSizeBytes
          ? `${(f.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB`
          : (f.ext ? f.ext.toUpperCase() : (isAudio ? "AUDIO" : "VIDEO"));
        addButton(f.label, sizeBadge, () => {
          const baseName = cachedProbeData?.title || document.title;
          startImmediateDownload({
            url: location.href,
            title: baseName,
            filename: `${baseName}.${f.ext || (isAudio ? "mp3" : "mp4")}`,
            mode: isAudio ? "audio" : "video",
            formatId: f.id,
            audioFormat: f.id === "audio-m4a" ? "m4a" : (isAudio ? "mp3" : null),
            pageUrl: location.href,
            headers: { Referer: location.href }
          });
        });
      }
    } else if (isKnownSite || document.querySelector("video")) {
      if (isProbeLoading) {
        const loading = document.createElement("div");
        loading.style.cssText = "padding:8px 10px;font-size:11px;color:#94a3b8;";
        loading.textContent = t("กำลังดึงความละเอียดทั้งหมด...", "Loading all resolutions...");
        menu.appendChild(loading);
      }
      addButton(t("ดาวน์โหลดวิดีโอคุณภาพสูงสุด", "Download Best Video"), "VIDEO", () => {
        startImmediateDownload({
          url: location.href,
          title: document.title,
          mode: "video",
          pageUrl: location.href,
          headers: { Referer: location.href }
        });
      });

      addButton(t("ดาวน์โหลดเฉพาะเสียง (MP3)", "Download Audio (MP3)"), "MP3", () => {
        startImmediateDownload({
          url: location.href,
          title: document.title,
          mode: "audio",
          formatId: "audio-mp3",
          audioFormat: "mp3",
          pageUrl: location.href,
          headers: { Referer: location.href }
        });
      });
    }

    if (activeMediaEl && activeMediaEl.currentSrc && activeMediaEl.currentSrc.startsWith("http")) {
      const sep = document.createElement("div");
      sep.className = "sep";
      menu.appendChild(sep);
      addButton(t("โหลดสตรีมจากตัวเล่นนี้", "Download Direct Player Stream"), "DIRECT", () => {
        startImmediateDownload({
          url: activeMediaEl.currentSrc,
          title: document.title,
          mode: activeMediaEl.tagName === "AUDIO" ? "audio" : "video",
          pageUrl: location.href,
          headers: { Referer: location.href }
        });
      });
    }

    if (sniffedMedia.length > 0) {
      const sep = document.createElement("div");
      sep.className = "sep";
      menu.appendChild(sep);
      for (const item of sniffedMedia.slice(0, 5)) {
        const sizeLabel = item.contentLength > 0 ? `${(item.contentLength / (1024 * 1024)).toFixed(1)} MB` : item.mode.toUpperCase();
        addButton(item.label, sizeLabel, () => {
          startImmediateDownload({
            url: item.url,
            title: document.title,
            mode: item.mode,
            pageUrl: location.href,
            headers: { Referer: location.href, ...(item.headers || {}) }
          });
        });
      }
    }
  }

  // Dock floating pill ABOVE hovered video/audio element
  document.addEventListener(
    "mouseover",
    (e) => {
      if (dismissedOnPage || !settings.floatingButtonEnabled) return;
      const media = e.target?.closest?.("video, audio");
      if (!media) return;
      activeMediaEl = media;
      ensureFloatingPill();
      renderDropdown();
      repositionAboveVideo();
    },
    true
  );

  window.addEventListener("scroll", () => {
    if (hostEl && !menuOpen) repositionAboveVideo();
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (hostEl) repositionAboveVideo();
  }, { passive: true });

  // Re-check on SPA navigation (YouTube, TikTok, X, Facebook)
  let lastHref = location.href;
  const observer = new MutationObserver(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      lastPrefetchedUrl = "";
      cachedProbeData = null;
      isProbeLoading = false;
      dismissedOnPage = false;
      setTimeout(refreshTabMedia, 400);
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  setTimeout(refreshTabMedia, 600);
})();
