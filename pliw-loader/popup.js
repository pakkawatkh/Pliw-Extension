let currentSettings = {
  floatingButtonEnabled: true,
  interceptDownloadsEnabled: true,
  language: "th"
};
let activeTab = null;

const t = (th, en) => (currentSettings.language === "en" ? en : th);

function applyLabels() {
  document.getElementById("lang-btn").textContent = currentSettings.language === "th" ? "EN" : "ไทย";
  document.getElementById("btn-video").textContent = t("โหลดวิดีโอหน้านี้", "Download Video");
  document.getElementById("btn-audio").textContent = t("โหลดเพลง (MP3)", "Download MP3");
  document.getElementById("detected-title").textContent = t("สื่อที่ตรวจพบในแท็บนี้", "Detected Media on Tab");
  document.getElementById("lbl-floating").textContent = t("ปุ่มลอยบนหน้าวิดีโอ", "Floating Download Button");
  document.getElementById("lbl-floating-sub").textContent = t("เปิด/ปิดได้ทันที • ลากย้ายตำแหน่งได้", "Toggle instantly · Drag to move");
  document.getElementById("lbl-intercept").textContent = t("ดักจับไฟล์ดาวน์โหลดขนาดใหญ่ (≥ 5 MB)", "Intercept Large Downloads (≥ 5 MB)");
}

function showFeedback(text, isError = false) {
  const el = document.getElementById("feedback");
  el.textContent = text;
  el.style.color = isError ? "#FF453A" : "#34C759";
  setTimeout(() => { el.textContent = ""; }, 2600);
}

async function sendDownload(payload) {
  const resp = await chrome.runtime.sendMessage({ type: "SEND_TO_PLIWLOADER", payload });
  if (resp && resp.ok) {
    showFeedback(t("ส่งไปยัง PliwLoader แล้ว!", "Sent to PliwLoader!"));
  } else {
    showFeedback(t("ไม่พบแอป PliwLoader — กรุณาเปิดแอปบน Mac", "PliwLoader app offline — please launch it"), true);
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab;

  const healthResp = await chrome.runtime.sendMessage({ type: "CHECK_HEALTH" });
  if (healthResp?.settings) currentSettings = healthResp.settings;
  applyLabels();

  const statusPill = document.getElementById("status-pill");
  if (healthResp?.ok) {
    statusPill.className = "status online";
    statusPill.textContent = t("เชื่อมต่อ PliwLoader แล้ว", "Connected to PliwLoader");
  } else {
    statusPill.className = "status offline";
    statusPill.textContent = t("แอป PliwLoader ปิดอยู่", "PliwLoader Desktop Offline");
  }

  document.getElementById("toggle-floating").checked = Boolean(currentSettings.floatingButtonEnabled);
  document.getElementById("toggle-intercept").checked = Boolean(currentSettings.interceptDownloadsEnabled);

  const tabResp = await chrome.runtime.sendMessage({
    type: "GET_TAB_MEDIA",
    tabId: tab?.id,
    tabUrl: tab?.url,
    tabTitle: tab?.title
  });

  const listEl = document.getElementById("media-list");
  listEl.innerHTML = "";
  const media = tabResp?.media || [];
  if (media.length === 0) {
    listEl.innerHTML = `<div class="empty">${t("ยังไม่มีสตรีมสื่อที่ดักจับได้ (กดปุ่มด้านบนเพื่อโหลดจากหน้านี้ได้เลย)", "No direct streams sniffed yet (use buttons above for this page)")}</div>`;
  } else {
    for (const item of media) {
      const row = document.createElement("div");
      row.className = "media-item";
      const name = document.createElement("span");
      name.className = "media-name";
      name.textContent = item.label;
      const btn = document.createElement("button");
      btn.className = "media-btn";
      btn.textContent = t("โหลด", "Get");
      btn.addEventListener("click", () => {
        sendDownload({
          url: item.url,
          title: tab?.title || item.label,
          mode: item.mode,
          pageUrl: tab?.url,
          headers: { Referer: tab?.url || "", ...(item.headers || {}) }
        });
      });
      row.append(name, btn);
      listEl.appendChild(row);
    }
  }
}

document.getElementById("btn-video").addEventListener("click", () => {
  if (!activeTab?.url) return;
  sendDownload({
    url: activeTab.url,
    title: activeTab.title,
    mode: "video",
    pageUrl: activeTab.url,
    headers: { Referer: activeTab.url }
  });
});

document.getElementById("btn-audio").addEventListener("click", () => {
  if (!activeTab?.url) return;
  sendDownload({
    url: activeTab.url,
    title: activeTab.title,
    mode: "audio",
    audioFormat: "mp3",
    pageUrl: activeTab.url,
    headers: { Referer: activeTab.url }
  });
});

document.getElementById("lang-btn").addEventListener("click", async () => {
  currentSettings.language = currentSettings.language === "th" ? "en" : "th";
  await chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", settings: { language: currentSettings.language } });
  applyLabels();
  init();
});

document.getElementById("toggle-floating").addEventListener("change", async (e) => {
  const enabled = e.target.checked;
  await chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", settings: { floatingButtonEnabled: enabled } });
  if (activeTab?.id != null) {
    chrome.tabs.sendMessage(activeTab.id, { type: "SET_FLOATING_VISIBLE", enabled }).catch(() => {});
  }
});

document.getElementById("toggle-intercept").addEventListener("change", async (e) => {
  await chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", settings: { interceptDownloadsEnabled: e.target.checked } });
});

init();
