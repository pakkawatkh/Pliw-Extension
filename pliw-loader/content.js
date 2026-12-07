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
  let userDraggedPosition = false;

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
    if (!hostEl || userDraggedPosition) return;
    const media = activeMediaEl || document.querySelector("video");
    if (!media) return;
    const rect = media.getBoundingClientRect();
    if (rect.width >= 160 && rect.height >= 90 && rect.bottom > 0 && rect.top < window.innerHeight) {
      const pillHeight = 36;
      const topPos = Math.max(8, Math.round(rect.top - pillHeight - 6));
      const leftPos = Math.max(10, Math.min(window.innerWidth - 200, Math.round(rect.right - 185)));
      hostEl.style.top = `${topPos}px`;
      hostEl.style.left = `${leftPos}px`;
      hostEl.style.right = "auto";
    }
  }

  function ensureFloatingPill() {
    if (hostEl || dismissedOnPage || !settings.floatingButtonEnabled) return;

    hostEl = document.createElement("div");
    hostEl.id = "pliwloader-floating-host";
    hostEl.style.cssText = "position:fixed;top:14px;right:18px;z-index:2147483646;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif;";
    shadow = hostEl.attachShadow({ mode: "closed" });

    shadow.innerHTML = `
      <style>
        .wrap { position: relative; display: flex; flex-direction: column; align-items: flex-end; }
        .pill {
          display: inline-flex; align-items: center; gap: 7px;
          background: linear-gradient(135deg, #0ea5e9 0%, #2563eb 58%, #1d4ed8 100%);
          color: #fff;
          border: 1px solid rgba(255,255,255,0.34); border-radius: 999px;
          padding: 7px 12px 7px 10px; font-size: 12.5px; font-weight: 700;
          letter-spacing: -0.1px;
          box-shadow: 0 8px 24px rgba(37, 99, 235, 0.48), 0 2px 6px rgba(0,0,0,0.28);
          cursor: grab; user-select: none;
          transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
        }
        .pill:hover {
          transform: translateY(-1px) scale(1.02);
          box-shadow: 0 10px 28px rgba(14, 165, 233, 0.58), 0 3px 10px rgba(0,0,0,0.32);
          filter: brightness(1.06);
        }
        .pill.dragging { cursor: grabbing; transform: scale(1.03); opacity: 0.94; }
        .grip {
          display: inline-flex; opacity: 0.72; font-size: 11px; letter-spacing: -1px;
          padding-right: 1px;
        }
        .dl-ico {
          width: 18px; height: 18px; border-radius: 50%;
          background: rgba(255,255,255,0.22);
          display: inline-flex; align-items: center; justify-content: center;
          font-size: 11px; font-weight: 900;
        }
        .close {
          margin-left: 3px; width: 18px; height: 18px; border-radius: 50%;
          display: inline-flex; align-items: center; justify-content: center;
          background: rgba(0,0,0,0.22); color: rgba(255,255,255,0.92);
          font-size: 13px; line-height: 1; cursor: pointer;
          transition: background 0.12s ease;
        }
        .close:hover { background: rgba(239, 68, 68, 0.92); color: #fff; }
        .menu {
          margin-top: 8px; width: 272px; background: rgba(16, 20, 30, 0.97);
          color: #f5f7fa; border: 1px solid rgba(56,189,248,0.28);
          border-radius: 13px; padding: 6px; box-shadow: 0 14px 36px rgba(0,0,0,0.52);
          backdrop-filter: blur(16px); display: none; max-height: 320px; overflow-y: auto;
        }
        .menu.open { display: block; }
        .item {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          width: 100%; background: transparent; border: none; color: inherit;
          padding: 8px 10px; border-radius: 8px; text-align: left;
          font-size: 12px; cursor: pointer;
        }
        .item:hover { background: rgba(56,189,248,0.18); }
        .badge {
          font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px;
          background: rgba(14,165,233,0.25); color: #7dd3fc; flex-shrink: 0;
        }
        .sep { height: 1px; background: rgba(255,255,255,0.1); margin: 4px 6px; }
        .toast {
          margin-top: 6px; padding: 7px 11px; border-radius: 9px; font-size: 11.5px; font-weight: 600;
          background: rgba(16,20,30,0.96); color: #fff; border: 1px solid rgba(56,189,248,0.3);
          box-shadow: 0 6px 18px rgba(0,0,0,0.35); display: none;
        }
        .toast.show { display: block; }
      </style>
      <div class="wrap">
        <div class="pill" id="pliw-pill" title="Drag to move · Click to download">
          <span class="grip" aria-hidden="true">⋮⋮</span>
          <span class="dl-ico" aria-hidden="true">↓</span>
          <span id="pliw-label"></span>
          <span class="close" id="pliw-close" title="Hide">×</span>
        </div>
        <div class="menu" id="pliw-menu"></div>
        <div class="toast" id="pliw-toast"></div>
      </div>
    `;

    shadow.getElementById("pliw-label").textContent = `Pliw Loader • ${t("ดาวน์โหลด", "Download")}`;

    // Drag-to-move support with click-vs-drag threshold
    const pillEl = shadow.getElementById("pliw-pill");
    let isDragging = false;
    let movedDuringDrag = false;
    let startX = 0, startY = 0, origLeft = 0, origTop = 0;

    pillEl.addEventListener("mousedown", (e) => {
      if (e.target.id === "pliw-close" || e.button !== 0) return;
      isDragging = true;
      movedDuringDrag = false;
      const rect = hostEl.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      pillEl.classList.add("dragging");
      e.preventDefault();
    });

    window.addEventListener("mousemove", (e) => {
      if (!isDragging || !hostEl) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        movedDuringDrag = true;
        userDraggedPosition = true;
      }
      if (movedDuringDrag) {
        const nextLeft = Math.max(6, Math.min(window.innerWidth - 140, origLeft + dx));
        const nextTop = Math.max(6, Math.min(window.innerHeight - 44, origTop + dy));
        hostEl.style.left = `${Math.round(nextLeft)}px`;
        hostEl.style.top = `${Math.round(nextTop)}px`;
        hostEl.style.right = "auto";
      }
    });

    window.addEventListener("mouseup", () => {
      if (!isDragging) return;
      isDragging = false;
      pillEl.classList.remove("dragging");
    });

    pillEl.addEventListener("click", (e) => {
      if (e.target.id === "pliw-close") return;
      if (movedDuringDrag) {
        movedDuringDrag = false;
        return;
      }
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

  // Listen for instant ON/OFF toggle from extension popup without page refresh
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "SET_FLOATING_VISIBLE") {
      settings.floatingButtonEnabled = Boolean(msg.enabled);
      if (!settings.floatingButtonEnabled) {
        hostEl?.remove();
        hostEl = null;
      } else {
        dismissedOnPage = false;
        ensureFloatingPill();
        renderDropdown();
        repositionAboveVideo();
      }
    }
  });

  function showToast(text) {
    if (!shadow) return;
    const toast = shadow.getElementById("pliw-toast");
    toast.textContent = text;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 2800);
  }

  // In-page Popup Dialog (stays right inside the browser tab, no app window switch!)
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
      // Show EVERY available resolution & audio format directly in the dropdown!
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
