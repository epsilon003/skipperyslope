/**
 * content.js — YT AutoSkip
 *
 * Runs inside YouTube watch pages. Responsibilities:
 *  1. Load selector config (local bundled JSON, optionally overridden by a
 *     remote JSON the background worker fetched and cached).
 *  2. Continuously watch for a skip button and click it the instant it's
 *     clickable.
 *  3. Fast-forward through unskippable ads by seeking the <video> element.
 *  4. Mute ad audio while seeking (avoids a jarring blast of sound).
 *  5. Track simple stats (ads skipped, estimated seconds saved) and persist
 *     them via chrome.storage so the popup can display them.
 *
 * Designed to keep working even if YouTube renames a class — the selector
 * list is data, not code, so fixing breakage is a one-line config change
 * rather than a new release.
 */

(function () {
  "use strict";

  const DEFAULT_CONFIG_URL = chrome.runtime.getURL("src/selectors.json");
  const POLL_INTERVAL_MS = 250;
  const STATE_KEY = "ytAutoSkip:stats";
  const SETTINGS_KEY = "ytAutoSkip:settings";

  /** @type {{skipButtonSelectors: string[], overlayCloseSelectors: string[], adIndicatorSelectors: string[], muteAdsSelectors: string[]}} */
  let config = null;
  let settings = { enabled: true, fastForwardUnskippable: true, remoteConfigUrl: "" };
  let stats = { adsSkipped: 0, secondsSaved: 0 };

  let wasAdShowing = false;
  let adStartTime = null;
  let originalMutedState = null;

  // ---------- Config / settings loading ----------

  async function loadConfig() {
    try {
      const stored = await chrome.storage.local.get(["ytAutoSkip:config"]);
      if (stored && stored["ytAutoSkip:config"]) {
        config = stored["ytAutoSkip:config"];
        return;
      }
    } catch (e) {
      // fall through to bundled default
    }
    const res = await fetch(DEFAULT_CONFIG_URL);
    config = await res.json();
  }

  async function loadSettings() {
    try {
      const stored = await chrome.storage.local.get([SETTINGS_KEY, STATE_KEY]);
      if (stored[SETTINGS_KEY]) settings = { ...settings, ...stored[SETTINGS_KEY] };
      if (stored[STATE_KEY]) stats = { ...stats, ...stored[STATE_KEY] };
    } catch (e) {
      // use defaults
    }
  }

  // React live if the popup changes settings while this page is open.
  chrome.storage.onChanged?.addListener((changes) => {
    if (changes[SETTINGS_KEY]) {
      settings = { ...settings, ...changes[SETTINGS_KEY].newValue };
    }
    if (changes["ytAutoSkip:config"]) {
      config = changes["ytAutoSkip:config"].newValue || config;
    }
  });

  async function persistStats() {
    try {
      await chrome.storage.local.set({ [STATE_KEY]: stats });
    } catch (e) {
      /* best effort */
    }
  }

  // ---------- DOM helpers ----------

  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  }

  function queryFirstVisible(selectors) {
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el && isVisible(el)) return el;
      } catch (e) {
        // invalid selector (e.g. from a bad remote config) — skip it
      }
    }
    return null;
  }

  function getVideoEl() {
    return document.querySelector("video.html5-main-video") || document.querySelector("video");
  }

  function isAdShowing() {
    if (!config) return false;
    return config.adIndicatorSelectors.some((sel) => {
      try {
        return !!document.querySelector(sel);
      } catch (e) {
        return false;
      }
    });
  }

  // ---------- Core skip logic ----------

  function recordAdSkipped(secondsSaved) {
    stats.adsSkipped += 1;
    stats.secondsSaved += Math.max(0, Math.round(secondsSaved));
    persistStats();
    chrome.runtime.sendMessage({ type: "AD_SKIPPED", stats }).catch(() => {});
  }

  function handleAdStart() {
    const video = getVideoEl();
    adStartTime = video ? video.currentTime : 0;
    if (video && originalMutedState === null) {
      originalMutedState = video.muted;
    }
  }

  function handleAdEnd() {
    const video = getVideoEl();
    const endTime = video ? video.currentTime : 0;
    const elapsed = adStartTime !== null ? Math.max(0, endTime - adStartTime) : 0;
    // Restore whatever mute state the user had before we touched it.
    if (video && originalMutedState !== null) {
      video.muted = originalMutedState;
      originalMutedState = null;
    }
    adStartTime = null;
    return elapsed;
  }

  function tick() {
    if (!settings.enabled || !config) return;

    const adShowing = isAdShowing();

    if (adShowing && !wasAdShowing) {
      handleAdStart();
    }

    if (adShowing) {
      const skipBtn = queryFirstVisible(config.skipButtonSelectors);
      const overlayClose = queryFirstVisible(config.overlayCloseSelectors);
      const video = getVideoEl();

      if (overlayClose) overlayClose.click();

      if (skipBtn) {
        skipBtn.click();
      } else if (settings.fastForwardUnskippable && video) {
        // Mute while we fast-forward through an unskippable ad so the user
        // doesn't get a burst of loud ad audio while seeking.
        video.muted = true;
        if (video.duration && isFinite(video.duration)) {
          try {
            video.currentTime = video.duration;
          } catch (e) {
            /* some ads disallow seeking */
          }
        }
      }
    } else if (wasAdShowing) {
      // Ad just ended (skipped, finished, or fast-forwarded through).
      const elapsed = handleAdEnd();
      recordAdSkipped(elapsed);
    }

    wasAdShowing = adShowing;
  }

  // ---------- Boot ----------

  async function init() {
    await Promise.all([loadConfig(), loadSettings()]);
    setInterval(tick, POLL_INTERVAL_MS);

    // Ad UI mutates the DOM heavily; react immediately rather than waiting
    // for the next poll tick.
    const observer = new MutationObserver(() => tick());
    observer.observe(document.documentElement, { childList: true, subtree: true });

    tick();
  }

  init();
})();
