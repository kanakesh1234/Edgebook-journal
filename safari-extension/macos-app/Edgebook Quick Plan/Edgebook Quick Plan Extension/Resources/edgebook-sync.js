/* First-party sync running on https://edgebook-journal.vercel.app/*.
 * Mirrors user theme (`edgebook.theme`) and active session token into the Safari
 * extension storage so Quick Plan on TradingView stays logged in & theme-synced.
 */
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  if (!api?.runtime?.sendMessage) return;

  let lastTheme = null;
  let syncInFlight = false;

  async function syncState() {
    if (syncInFlight) return;
    syncInFlight = true;
    try {
      const themeRaw = window.localStorage.getItem("edgebook.theme");
      const theme = themeRaw === "light" || themeRaw === "dark" ? themeRaw : "system";
      lastTheme = theme;

      let token;
      let user = null;
      let explicitLoggedOut = false;
      try {
        const res = await fetch("/api/embed/session", { credentials: "include", cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data?.loggedIn && data?.token) {
            token = data.token;
            user = data.user ?? null;
          } else {
            explicitLoggedOut = true;
          }
        } else if (res.status === 401 || res.status === 403) {
          explicitLoggedOut = true;
        }
      } catch {
        /* ignore transient offline state — preserve existing session token */
      }

      const payload = {
        type: "EDGEBOOK_SYNC_FROM_SITE",
        theme,
      };
      if (token) {
        payload.token = token;
        payload.user = user;
      } else if (explicitLoggedOut) {
        payload.token = null;
        payload.user = null;
      }

      await api.runtime.sendMessage(payload);
    } catch {
      /* extension context might reload */
    } finally {
      syncInFlight = false;
    }
  }

  function pushThemeOnly() {
    const raw = window.localStorage.getItem("edgebook.theme");
    const theme = raw === "light" || raw === "dark" ? raw : "system";
    if (theme === lastTheme) return;
    lastTheme = theme;
    void api.runtime.sendMessage({ type: "EDGEBOOK_SYNC_FROM_SITE", theme }).catch(() => {});
  }

  // Watch theme changes cleanly (`data-theme` attribute flips immediately when user toggles)
  const mo = new MutationObserver(() => pushThemeOnly());
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  window.addEventListener("storage", (e) => {
    if (e.key === "edgebook.theme") pushThemeOnly();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncState();
  });
  window.addEventListener("edgebook:local-journal-saved", () => {
    void api.runtime.sendMessage({ type: "EDGEBOOK_JOURNAL_CHANGED", origin: "site" }).catch(() => {});
  });
  api.runtime.onMessage?.addListener((msg) => {
    if (msg?.type === "EDGEBOOK_REFRESH_JOURNAL") {
      window.dispatchEvent(new CustomEvent("edgebook:external-sync"));
    }
  });

  void syncState();
})();
