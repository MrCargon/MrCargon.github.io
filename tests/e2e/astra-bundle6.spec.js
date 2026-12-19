import { test, expect } from '@playwright/test';

/**
 * Astra seam review of bundles 4+5 (c03ca99..0fa454e), bundle 6.
 *   N02  closing Details and reopening it before the close animation ends leaves the
 *        dialog visible and keyboard-operable (the old hide timer used to hide it).
 *   N01  a destroyed PageManager never publishes the scene it was still building, and
 *        its slow-scene timer is gone with it.
 *   N03  a scene whose attach throws is not reported ready; it is retried once.
 *   N04  a failed navigation does not attach a waiting scene to the half-built page.
 *   N05  the 15 s hard stop holds even when startup-guard.js never arrives.
 *   N09  closing a game at once gives focus back to the Play button that opened it
 *        (regression guard: this already held, the primary launcher never disables it).
 *   N10  the game frame check's timeout aborts its outstanding HEAD request.
 */
test.describe.configure({ timeout: 120000 });

const THREE_MAIN = '**/build/three.module.min.js';

async function openProjects(page) {
    await page.goto('/#projects');
    await expect(page.locator('.project-grid')).toBeVisible({ timeout: 60000 });
    await page.waitForFunction(() => {
        const m = window.pageManager || (window.app && window.app.pageManager);
        return !!(m && m.projectsPageManager && m._singletonSetup && m._singletonSetup.gameLauncher);
    }, null, { timeout: 30000 });
    await page.click('#current-filter-btn');
    await page.click('.inline-filter-btn[data-category="all"]');
    await page.waitForTimeout(500);
    await page.evaluate(() => document.body.click());
    await page.waitForTimeout(200);
}

/** A stand-in scene: every property is a no-op callable, so page code can drive it. */
function installFakeEnv() {
    const make = (base) => new Proxy(base, {
        get(t, p) {
            if (p in t) return t[p];
            if (p === 'then' || typeof p === 'symbol') return undefined;
            return make(function () { return undefined; });
        },
    });
    window.__fakeEnv = make({ initialized: true, exploreMode: false, backgroundMode: true,
        setBackgroundMode() { return true; }, show() { return true; } });
}

// ---------------------------------------------------------------- N02
test('N02: Details closed and reopened at once stays visible and keyboard-operable', async ({ page }) => {
    await openProjects(page);
    const btn = page.locator('#snake-game .view-details-btn');
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#project-info-modal.active')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(700);
    await page.keyboard.press('Escape');              // close: focus goes back to the button
    await page.waitForTimeout(80);                    // well inside the 300 ms close animation
    await page.keyboard.press('Enter');               // reopen
    await page.waitForTimeout(800);                   // past the old hide timer
    const st = await page.evaluate(() => {
        const m = document.getElementById('project-info-modal');
        return { active: m.classList.contains('active'), display: getComputedStyle(m).display,
            focusInside: m.contains(document.activeElement) };
    });
    expect(st.active).toBe(true);
    expect(st.display, 'reopened dialog was hidden by the old close timer').not.toBe('none');
    expect(st.focusInside).toBe(true);
    for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => {
            const m = document.getElementById('project-info-modal');
            const a = document.activeElement;
            return m.contains(a) && a.getClientRects().length > 0;
        }), `Tab #${i + 1} lands on a visible control inside`).toBe(true);
    }
});

// ---------------------------------------------------------------- N01
test('N01: a manager destroyed while its scene is still building never publishes it', async ({ page }) => {
    const warnings = [];
    page.on('console', (m) => { if (/not ready after/.test(m.text())) warnings.push(m.text()); });
    // Scene held 9 s: past the 8 s slow-scene log, inside the scene's 10 s wait for three.js.
    await page.route(THREE_MAIN, async (r) => { await new Promise((res) => setTimeout(res, 9000)); await r.continue(); });
    // 'commit', not 'load': the held three.js module would hold the load event too.
    await page.goto('/#projects', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.pageManager && window.pageManager.currentPage === 'projects'
        && !window.pageManager.isTransitioning, null, { timeout: 30000 });
    const st0 = await page.evaluate(() => {
        const m = window.pageManager;
        window.__oldPm = m;
        m.destroy();
        return { at: performance.now(), published: !!window.spaceEnvironment };
    });
    expect(st0.published, 'scene must still be building when the manager is destroyed').toBe(false);
    expect(st0.at, 'destroyed before the 8 s slow-scene log is due').toBeLessThan(7500);
    // Let the old manager's scene build finish.
    await page.evaluate(() => window.__oldPm._spaceInit);
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => {
        const m = window.__oldPm;
        return {
            published: !!window.spaceEnvironment,
            pending: !!m._pendingSpace,
            booting: m._spaceBooting ? !!m._spaceBooting.initialized : null,
        };
    });
    console.log('N01:', JSON.stringify(st), 'warnings after destroy:', JSON.stringify(warnings));
    expect(st.published, 'destroyed manager published its scene').toBe(false);
    expect(st.pending).toBe(false);
    expect(st.booting, 'stale scene left initialized (not disposed)').not.toBe(true);
    expect(warnings, 'slow-scene timer outlived the manager').toEqual([]);
});

// ---------------------------------------------------------------- N03
test('N03: a scene whose attach throws is not reported ready, and is retried on the next page', async ({ page }) => {
    await page.route('https://cdn.jsdelivr.net/**', (r) => r.abort());     // no real scene
    await page.goto('/#projects');
    await expect(page.locator('.project-card').first()).toBeVisible({ timeout: 30000 });
    await page.waitForFunction(() => window.pageManager && window.pageManager.spaceStatus === 'failed', null, { timeout: 60000 });
    await page.evaluate(installFakeEnv);
    const st = await page.evaluate(() => {
        const m = window.pageManager;
        const real = m.updateTimeControlsVisibility;
        m.updateTimeControlsVisibility = () => { throw new Error('attach helper failed'); };
        m._pendingSpace = window.__fakeEnv;
        const result = m._attachPendingSpace();
        m.updateTimeControlsVisibility = real;
        return { result, status: m.spaceStatus, published: window.spaceEnvironment === window.__fakeEnv };
    });
    console.log('N03 after failed attach:', JSON.stringify(st));
    expect(st.result).toBe(false);
    expect(st.status).not.toBe('ready');
    expect(st.published, 'half-attached scene left published').toBe(false);
    // The next committed page gets it.
    await page.evaluate(() => window.pageManager.navigateToPage('about'));
    await page.waitForFunction(() => window.pageManager.currentPage === 'about' && !window.pageManager.isTransitioning);
    const st2 = await page.evaluate(() => ({ status: window.pageManager.spaceStatus,
        published: window.spaceEnvironment === window.__fakeEnv }));
    expect(st2).toEqual({ status: 'ready', published: true });
});

// ---------------------------------------------------------------- N04
test('N04: a failed navigation does not attach a waiting scene to the half-built page', async ({ page }) => {
    await page.route('https://cdn.jsdelivr.net/**', (r) => r.abort());
    await page.goto('/#projects');
    await expect(page.locator('.project-card').first()).toBeVisible({ timeout: 30000 });
    await page.waitForFunction(() => window.pageManager && window.pageManager.spaceStatus === 'failed', null, { timeout: 60000 });
    await page.evaluate(installFakeEnv);
    const st = await page.evaluate(async () => {
        const m = window.pageManager;
        const realInit = m.pages.about.init;
        // The old page is torn down and the new one rendered, then its init throws; the
        // scene becomes ready meanwhile.
        m.pages.about.init = () => { m._pendingSpace = window.__fakeEnv; throw new Error('about init failed'); };
        const ok = await m.navigateToPage('about');
        m.pages.about.init = realInit;
        return { ok, published: window.spaceEnvironment === window.__fakeEnv, pending: m._pendingSpace === window.__fakeEnv };
    });
    console.log('N04:', JSON.stringify(st));
    expect(st.ok).toBe(false);
    expect(st.published, 'scene attached to a failed page').toBe(false);
    expect(st.pending, 'scene still waits for a page that commits').toBe(true);
    // A later navigation that succeeds attaches it.
    await page.evaluate(() => window.pageManager.navigateToPage('projects'));
    await page.waitForFunction(() => window.pageManager.currentPage === 'projects' && !window.pageManager.isTransitioning);
    expect(await page.evaluate(() => window.spaceEnvironment === window.__fakeEnv)).toBe(true);
});

// ---------------------------------------------------------------- N05
test('N05: the hard stop holds at 15 s even when startup-guard.js never arrives', async ({ page }) => {
    await page.addInitScript(() => {
        window.__overlayGoneAt = null; window.__dcl = null;
        document.addEventListener('DOMContentLoaded', () => { window.__dcl = performance.now(); });
        const t = setInterval(() => {
            const ov = document.getElementById('loading-screen');
            if (ov && getComputedStyle(ov).display === 'none') { window.__overlayGoneAt = performance.now(); clearInterval(t); }
        }, 10);
    });
    await page.route('**/src/startup-guard.js', (r) => r.abort());          // guard missing
    // A slow deferred script: DOMContentLoaded (main.js's own clock) at ~6 s.
    await page.route('**/src/components/pages/ProjectsPageManager.js', async (r) => {
        await new Promise((res) => setTimeout(res, 6000)); await r.continue();
    });
    await page.route('**/header/header.html', () => {});                     // startup stalls
    await page.goto('/#about', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__overlayGoneAt !== null, null, { timeout: 40000 });
    const st = await page.evaluate(() => ({ gone: window.__overlayGoneAt, dcl: window.__dcl,
        guard: !!window.__startupHardStop,
        contentShown: !document.getElementById('content').classList.contains('hidden') }));
    console.log(`N05: DOMContentLoaded ${Math.round(st.dcl)} ms, overlay removed ${Math.round(st.gone)} ms`);
    expect(st.guard).toBe(false);
    expect(st.dcl).toBeGreaterThan(5000);
    expect(st.gone).toBeLessThanOrEqual(15300);
    expect(st.contentShown).toBe(true);
});

// ---------------------------------------------------------------- N09
for (const how of ['click', 'keyboard']) {
    test(`N09: closing a game at once returns focus to the Play button (${how})`, async ({ page }) => {
        await page.route('**/game-snake/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>g</title>game' }));
        await openProjects(page);
        const play = page.locator('#snake-game [data-game="snake"]');
        const before = (await play.textContent()).trim();
        if (how === 'click') await play.click();
        else { await play.focus(); await page.keyboard.press('Enter'); }
        await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 5000 });
        await page.keyboard.press('Escape');
        await expect(page.locator('#game-container.active')).toHaveCount(0, { timeout: 3000 });
        const st = await page.evaluate(() => {
            const b = document.querySelector('#snake-game [data-game="snake"]');
            return { onPlay: document.activeElement === b, disabled: b.disabled,
                active: document.activeElement && (document.activeElement.className || document.activeElement.tagName) };
        });
        console.log(`N09 ${how}:`, JSON.stringify(st));
        expect(st.onPlay, `focus went to ${st.active}`).toBe(true);
        expect(st.disabled).toBe(false);
        await page.waitForTimeout(1200);           // past any opener reset
        expect((await play.textContent()).trim(), 'Play button label changed after the close').toBe(before);
    });
}

// ---------------------------------------------------------------- N10
test('N10: the frame check timeout aborts its outstanding HEAD request', async ({ page }) => {
    await page.goto('/#about');
    await page.waitForFunction(() => !!window.ProjectsPageManager, null, { timeout: 30000 });
    const st = await page.evaluate(async () => {
        const signals = [];
        const realFetch = window.fetch;
        window.fetch = (url, opts) => {
            if (opts && opts.method === 'HEAD') { signals.push(opts.signal); return new Promise(() => {}); }
            return realFetch(url, opts);
        };
        const frame = document.createElement('iframe');
        frame.src = 'icon.svg';
        let failed = null;
        const cancel = window.ProjectsPageManager.watchGameFrame(frame, 'icon.svg',
            () => { failed = false; }, (reason) => { failed = reason; }, 1500);
        document.body.appendChild(frame);
        await new Promise((res) => setTimeout(res, 2500));
        if (cancel) cancel();
        window.fetch = realFetch;
        frame.remove();
        return { heads: signals.length, aborted: signals.map((s) => !!(s && s.aborted)), failed };
    });
    console.log('N10:', JSON.stringify(st));
    expect(st.heads).toBe(1);
    expect(st.failed).toBe('timed out');
    expect(st.aborted).toEqual([true]);
});
