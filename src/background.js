/**
 * background.js — YT AutoSkip (MV3 service worker)
 *
 * - Seeds default settings/config on install.
 * - If the user configured a remote selector-config URL (popup setting),
 *   periodically fetches it and caches the result in chrome.storage.local
 *   under "ytAutoSkip:config". The content script reads from storage first
 *   and falls back to the bundled local JSON, so a bad/unreachable remote
 *   URL never breaks the extension — it just means selectors stay on
 *   whatever was last cached (or the shipped default).
 * - Listens for AD_SKIPPED messages from content scripts to keep a running
 *   total and update the toolbar badge.
 */

const SETTINGS_KEY = "ytAutoSkip:settings";
const CONFIG_KEY = "ytAutoSkip:config";
const STATS_KEY = "ytAutoSkip:stats";
const REMOTE_FETCH_ALARM = "ytAutoSkip:refreshRemoteConfig";

const DEFAULT_SETTINGS = {
  enabled: true,
  fastForwardUnskippable: true,
  remoteConfigUrl: "",
};

async function getLocalDefaultConfig() {
  const url = chrome.runtime.getURL("src/selectors.json");
  const res = await fetch(url);
  return res.json();
}

function isPlausibleConfig(obj) {
  return (
    obj &&
    Array.isArray(obj.skipButtonSelectors) &&
    obj.skipButtonSelectors.length > 0
  );
}

async function refreshRemoteConfigIfConfigured() {
  const stored = await chrome.storage.local.get([SETTINGS_KEY]);
  const settings = { ...DEFAULT_SETTINGS, ...(stored[SETTINGS_KEY] || {}) };
  if (!settings.remoteConfigUrl) return;

  try {
    const res = await fetch(settings.remoteConfigUrl, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!isPlausibleConfig(json)) throw new Error("Remote config missing required fields");
    await chrome.storage.local.set({ [CONFIG_KEY]: json });
    console.info("[YT AutoSkip] Remote selector config refreshed.");
  } catch (err) {
    console.warn("[YT AutoSkip] Remote config fetch failed, keeping last-known-good config.", err);
  }
}

async function setBadge(stats) {
  try {
    await chrome.action.setBadgeText({ text: stats.adsSkipped > 0 ? String(stats.adsSkipped) : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#DC2828" });
  } catch (e) {
    /* badge API may be unavailable in some contexts; non-fatal */
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get([SETTINGS_KEY, CONFIG_KEY, STATS_KEY]);

  if (!stored[SETTINGS_KEY]) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: DEFAULT_SETTINGS });
  }
  if (!stored[CONFIG_KEY]) {
    const defaultConfig = await getLocalDefaultConfig();
    await chrome.storage.local.set({ [CONFIG_KEY]: defaultConfig });
  }
  if (!stored[STATS_KEY]) {
    await chrome.storage.local.set({ [STATS_KEY]: { adsSkipped: 0, secondsSaved: 0 } });
  }

  // Refresh remote config (if configured) every 6 hours.
  chrome.alarms?.create(REMOTE_FETCH_ALARM, { periodInMinutes: 360 });
  refreshRemoteConfigIfConfigured();
});

chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === REMOTE_FETCH_ALARM) {
    refreshRemoteConfigIfConfigured();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "AD_SKIPPED") {
    setBadge(message.stats);
    sendResponse?.({ ok: true });
  }
  if (message?.type === "REFRESH_REMOTE_CONFIG") {
    refreshRemoteConfigIfConfigured().then(() => sendResponse?.({ ok: true }));
    return true; // keep channel open for async response
  }
  return false;
});
