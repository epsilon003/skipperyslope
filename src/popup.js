/**
 * popup.js — YT AutoSkip popup logic
 */

const SETTINGS_KEY = "ytAutoSkip:settings";
const CONFIG_KEY = "ytAutoSkip:config";
const STATS_KEY = "ytAutoSkip:stats";

const DEFAULT_SETTINGS = {
  enabled: true,
  fastForwardUnskippable: true,
  remoteConfigUrl: "",
};

const el = {
  powerToggle: document.getElementById("powerToggle"),
  statusBanner: document.getElementById("statusBanner"),
  statusLabel: document.getElementById("statusLabel"),
  statAdsSkipped: document.getElementById("statAdsSkipped"),
  statTimeSaved: document.getElementById("statTimeSaved"),
  ffwdToggle: document.getElementById("ffwdToggle"),
  remoteConfigUrl: document.getElementById("remoteConfigUrl"),
  saveConfigBtn: document.getElementById("saveConfigBtn"),
  configMeta: document.getElementById("configMeta"),
  resetStatsBtn: document.getElementById("resetStatsBtn"),
};

function formatDuration(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function renderSettings(settings) {
  const enabled = settings.enabled !== false;
  el.powerToggle.setAttribute("aria-checked", String(enabled));
  el.statusBanner.dataset.state = enabled ? "on" : "off";
  el.statusLabel.textContent = enabled
    ? "Watching for ads"
    : "Paused";
  el.ffwdToggle.checked = settings.fastForwardUnskippable !== false;
  el.remoteConfigUrl.value = settings.remoteConfigUrl || "";
  el.configMeta.textContent = settings.remoteConfigUrl
    ? "Remote config active"
    : "Using bundled defaults";
  el.configMeta.dataset.state = settings.remoteConfigUrl ? "ok" : "";
}

function renderStats(stats) {
  el.statAdsSkipped.textContent = String(stats.adsSkipped || 0);
  el.statTimeSaved.textContent = formatDuration(stats.secondsSaved || 0);
}

async function loadAndRender() {
  const stored = await chrome.storage.local.get([SETTINGS_KEY, STATS_KEY]);
  const settings = { ...DEFAULT_SETTINGS, ...(stored[SETTINGS_KEY] || {}) };
  const stats = stored[STATS_KEY] || { adsSkipped: 0, secondsSaved: 0 };
  renderSettings(settings);
  renderStats(stats);
}

async function updateSettings(patch) {
  const stored = await chrome.storage.local.get([SETTINGS_KEY]);
  const current = { ...DEFAULT_SETTINGS, ...(stored[SETTINGS_KEY] || {}) };
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  renderSettings(next);
}

el.powerToggle.addEventListener("click", async () => {
  const currentlyOn = el.powerToggle.getAttribute("aria-checked") === "true";
  await updateSettings({ enabled: !currentlyOn });
});

el.ffwdToggle.addEventListener("change", async () => {
  await updateSettings({ fastForwardUnskippable: el.ffwdToggle.checked });
});

el.saveConfigBtn.addEventListener("click", async () => {
  const url = el.remoteConfigUrl.value.trim();

  if (url && !/^https?:\/\//i.test(url)) {
    el.configMeta.textContent = "URL must start with http:// or https://";
    el.configMeta.dataset.state = "error";
    return;
  }

  await updateSettings({ remoteConfigUrl: url });

  if (url) {
    el.configMeta.textContent = "Checking…";
    el.configMeta.dataset.state = "";
    try {
      const response = await chrome.runtime.sendMessage({ type: "REFRESH_REMOTE_CONFIG" });
      if (response?.ok) {
        el.configMeta.textContent = "Remote config active";
        el.configMeta.dataset.state = "ok";
      } else {
        throw new Error("no response");
      }
    } catch (e) {
      el.configMeta.textContent = "Couldn't reach that URL — using last-known config";
      el.configMeta.dataset.state = "error";
    }
  } else {
    el.configMeta.textContent = "Using bundled defaults";
    el.configMeta.dataset.state = "";
  }
});

el.resetStatsBtn.addEventListener("click", async () => {
  const zeroed = { adsSkipped: 0, secondsSaved: 0 };
  await chrome.storage.local.set({ [STATS_KEY]: zeroed });
  renderStats(zeroed);
  try {
    await chrome.action.setBadgeText({ text: "" });
  } catch (e) {
    /* non-fatal */
  }
});

// Keep the popup live if a background ad-skip event updates stats while open.
chrome.storage.onChanged?.addListener((changes) => {
  if (changes[STATS_KEY]) renderStats(changes[STATS_KEY].newValue);
  if (changes[SETTINGS_KEY]) renderSettings({ ...DEFAULT_SETTINGS, ...changes[SETTINGS_KEY].newValue });
});

loadAndRender();
