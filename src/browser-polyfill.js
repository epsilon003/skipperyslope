// browser-polyfill.js
// Minimal shim so the rest of the codebase can use `chrome.*` consistently,
// even when running in Firefox where the native namespace is `browser.*`.
//
// We don't pull in the full Mozilla webextension-polyfill (extra weight for
// a small project); instead we alias `browser` -> `chrome` when needed and
// promisify the handful of callback-based APIs we actually use.

(function () {
  const root = typeof globalThis !== "undefined" ? globalThis : self;

  // Firefox ships a native `browser` global that is promise-based already.
  // Chrome (MV3) ships `chrome` which is callback-based (with partial
  // promise support in newer versions). We normalize to a single `chrome`
  // reference so call sites don't need to branch.
  if (typeof root.browser !== "undefined" && typeof root.chrome === "undefined") {
    root.chrome = root.browser;
  }

  // If running in Chrome, wrap the handful of storage/runtime methods we use
  // so they return Promises too, matching Firefox's native behavior.
  // Chrome MV3 already supports promises for most storage/runtime calls in
  // current versions, but we guard defensively for older versions.
  function promisify(fn, thisArg) {
    return function (...args) {
      return new Promise((resolve, reject) => {
        try {
          const maybePromise = fn.apply(thisArg, [
            ...args,
            (result) => {
              const err = root.chrome?.runtime?.lastError;
              if (err) reject(new Error(err.message));
              else resolve(result);
            },
          ]);
          // If the underlying call already returned a Promise (newer Chrome),
          // just use that instead of waiting on the callback path.
          if (maybePromise && typeof maybePromise.then === "function") {
            maybePromise.then(resolve, reject);
          }
        } catch (e) {
          reject(e);
        }
      });
    };
  }

  if (root.chrome && root.chrome.storage && root.chrome.storage.local) {
    const local = root.chrome.storage.local;
    if (!local.__promisified) {
      const rawGet = local.get.bind(local);
      const rawSet = local.set.bind(local);
      local.get = promisify(rawGet);
      local.set = promisify(rawSet);
      local.__promisified = true;
    }
  }
})();
