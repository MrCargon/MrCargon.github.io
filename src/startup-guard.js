/**
 * startup-guard.js - the loading screen's hard stop, started at the top of index.html.
 *
 * main.js used to start the 15 s hard stop at DOMContentLoaded. Deferred scripts run
 * before DOMContentLoaded, in order, so ONE stalled deferred script (a slow CDN edge,
 * a dropped connection) held DOMContentLoaded back and the overlay never left: the
 * visitor saw "Initializing systems..." forever (Astra bundle 5).
 *
 * This file depends on nothing and nothing depends on it: it is loaded `async` from the
 * <head>, so it neither waits for the deferred scripts nor blocks the parser, and its
 * clock counts from navigation start (performance.now() is 0 there), not from when it
 * happened to arrive. A file, not an inline script: the CSP allows no inline script but
 * the import map (see the comment above the CSP in index.html, and boot.js).
 *
 * At the deadline it reveals the page and removes the overlay at once (no fade), the
 * same thing main.js's removeLoadingOverlayNow() does. main.js reads
 * window.__startupHardStop.deadline so both use the same instant.
 */
(function () {
    const MAX_MS = 15000;
    const guard = window.__startupHardStop = { deadline: MAX_MS, fired: false };

    function fire() {
        guard.fired = true;
        const content = document.getElementById('content');
        if (content) content.classList.remove('hidden');
        const el = document.getElementById('loading-screen');
        if (!el || el.style.display === 'none') return;
        console.warn('Startup still busy after ' + MAX_MS + ' ms - showing the page');
        el.style.display = 'none';
        el.setAttribute('aria-hidden', 'true');
        el.setAttribute('aria-busy', 'false');
    }

    const now = (window.performance && performance.now) ? performance.now() : 0;
    setTimeout(fire, Math.max(0, MAX_MS - now));
})();
