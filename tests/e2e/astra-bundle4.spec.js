import { test, expect } from '@playwright/test';

/**
 * Astra seam review, bundle 4 (review of aba6f98..c03ca99).
 *   F01  the first page is shown at once; the 3D scene loads in the background.
 *   F02  a scene that finishes while no page is committed (or mid-transition) waits and
 *        is attached once the page has rendered, never before.
 *   F03  the 15 s startup hard stop removes the overlay at the deadline itself.
 *   F05  closing a game cancels its frame check: no error UI and no focus move afterwards.
 *   A01  a fast close gives focus back to an enabled control.
 *   A02  the focus trap never swallows Tab with nowhere to go: it falls back to the dialog.
 */
test.describe.configure({ timeout: 120000 });

const CDN = 'https://cdn.jsdelivr.net/**';
// Only the first three.js file is held, so the delay does not stack along the import chain
// (and stays inside the scene's own 10 s wait for three.js).
const THREE_MAIN = '**/build/three.module.min.js';

/** Record (in page time, ms since navigation start) when the first page became usable:
 *  overlay gone, content shown, `selector` visible. */
async function trackUsable(page, selector) {
    await page.addInitScript((sel) => {
        window.__usableAt = null;
        const t = setInterval(() => {
            const ov = document.getElementById('loading-screen');
            const overlayGone = !ov || getComputedStyle(ov).display === 'none';
            const content = document.getElementById('content');
            const shown = content && !content.classList.contains('hidden');
            const el = document.querySelector(sel);
            const visible = el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
            if (overlayGone && shown && visible) { window.__usableAt = performance.now(); clearInterval(t); }
        }, 25);
    }, selector);
}

// ---------------------------------------------------------------- F01
test('F01: stalled three.js CDN - first page usable without waiting for 3D', async ({ page }) => {
    await page.route(CDN, () => {});                       // never answers
    await trackUsable(page, '.project-card');
    await page.goto('/#projects', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__usableAt !== null, null, { timeout: 30000 });
    const at = await page.evaluate(() => window.__usableAt);
    console.log(`F01 stalled CDN: first page usable at ${Math.round(at)} ms`);
    expect(at).toBeLessThan(5000);
});

test('F01: normal load - time to first usable page (measurement)', async ({ page }) => {
    await trackUsable(page, '.project-card');
    await page.goto('/#projects', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__usableAt !== null, null, { timeout: 30000 });
    const at = await page.evaluate(() => window.__usableAt);
    console.log(`F01 normal load: first page usable at ${Math.round(at)} ms`);
    expect(at).toBeLessThan(15000);
});

for (const route of [{ hash: '#projects', sel: '.project-card', main: false }, { hash: '', sel: '#identity-card', main: true }]) {
    test(`F01: slow but healthy scene - ${route.main ? 'Main' : 'Projects'} usable at once, scene attached later`, async ({ page }) => {
        await page.route(THREE_MAIN, async (r) => { await new Promise((res) => setTimeout(res, 6000)); await r.continue(); });
        await trackUsable(page, route.sel);
        await page.goto('/' + route.hash, { waitUntil: 'commit' });
        await page.waitForFunction(() => window.__usableAt !== null, null, { timeout: 30000 });
        const at = await page.evaluate(() => window.__usableAt);
        console.log(`F01 slow scene (${route.main ? 'main' : 'projects'}): first page usable at ${Math.round(at)} ms`);
        expect(at).toBeLessThan(5000);
        // The scene still arrives, and in the right mode for the page.
        await page.waitForFunction(() => window.spaceEnvironment && window.spaceEnvironment.initialized,
            null, { timeout: 60000 });
        await expect.poll(() => page.evaluate(() => window.pageManager.spaceStatus), { timeout: 10000 }).toBe('ready');
        expect(await page.evaluate(() => window.spaceEnvironment.backgroundMode)).toBe(!route.main);
        if (route.main) {
            // Main's scene half ran: the scene's camera controls are wired to this page.
            expect(await page.evaluate(() => !!window.pageManager._boundHandlers.cameraControlHandler)).toBe(true);
        }
    });
}

// ---------------------------------------------------------------- F02
test('F02: scene finishing while the first page is still loading is attached after the page commits', async ({ page }) => {
    // Every value ever put on window.spaceEnvironment, with the page state at that moment.
    await page.addInitScript(() => {
        window.__spaceSets = [];
        let v = null;
        Object.defineProperty(window, 'spaceEnvironment', {
            configurable: true,
            get: () => v,
            set: (nv) => {
                v = nv;
                if (!nv) return;
                const m = window.pageManager;
                window.__spaceSets.push({
                    initialized: !!nv.initialized,
                    page: m ? m.currentPage : 'no manager',
                    transitioning: m ? !!m.isTransitioning : null,
                });
            },
        });
    });
    // Scene a bit slow (past the 8 s budget), the page's HTML much slower still.
    await page.route(THREE_MAIN, async (r) => { await new Promise((res) => setTimeout(res, 8500)); await r.continue(); });
    await page.route('**/projectsPage.html', async (r) => { await new Promise((res) => setTimeout(res, 26000)); await r.continue(); });
    await page.goto('/#projects', { waitUntil: 'commit' });
    await expect(page.locator('.project-card').first()).toBeVisible({ timeout: 60000 });
    await page.waitForFunction(() => window.spaceEnvironment && window.spaceEnvironment.initialized, null, { timeout: 60000 });
    await page.waitForTimeout(1000);
    const sets = await page.evaluate(() => window.__spaceSets);
    console.log('F02 sets:', JSON.stringify(sets));
    for (const s of sets) {
        expect(s, 'scene published to page code while not ready / no page / mid-transition').toEqual(
            { initialized: true, page: 'projects', transitioning: false });
    }
    expect(sets.length).toBe(1);
    expect(await page.evaluate(() => window.spaceEnvironment.backgroundMode)).toBe(true);
});

// ---------------------------------------------------------------- F03
test('F03: the 15 s hard stop removes the overlay at the deadline', async ({ page }) => {
    await page.addInitScript(() => {
        window.__dcl = null; window.__overlayGoneAt = null;
        document.addEventListener('DOMContentLoaded', () => { window.__dcl = performance.now(); });
        const t = setInterval(() => {
            const ov = document.getElementById('loading-screen');
            if (ov && getComputedStyle(ov).display === 'none') { window.__overlayGoneAt = performance.now(); clearInterval(t); }
        }, 10);
    });
    await page.route('**/header/header.html', () => {});   // the shell fetch hangs (10 s timeout x retries)
    await page.goto('/#about', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__overlayGoneAt !== null, null, { timeout: 30000 });
    const { dcl, gone } = await page.evaluate(() => ({ dcl: window.__dcl, gone: window.__overlayGoneAt }));
    const after = gone - dcl;
    console.log(`F03: overlay removed ${Math.round(after)} ms after DOMContentLoaded`);
    expect(after).toBeLessThanOrEqual(15150);
});

// ---------------------------------------------------------------- game modal helpers
async function openProjects(page) {
    await page.goto('/#projects');
    await expect(page.locator('.project-grid')).toBeVisible({ timeout: 60000 });
    await page.waitForFunction(() => {
        const m = window.pageManager || (window.app && window.app.pageManager);
        return !!(m && m.projectsPageManager && m._singletonSetup && m._singletonSetup.gameLauncher);
    }, null, { timeout: 30000 });
    await showAllProjects(page);
}

async function showAllProjects(page) {
    await page.click('#current-filter-btn');
    await page.click('.inline-filter-btn[data-category="all"]');
    await page.waitForTimeout(500);
    await page.evaluate(() => document.body.click());
    await page.waitForTimeout(200);
}

async function useFallbackManager(page) {
    await page.evaluate(async () => {
        const m = window.pageManager || (window.app && window.app.pageManager);
        document.removeEventListener('click', m._boundHandlers.gameLaunchHandler);
        m.projectsPageManager.cleanup();
        const saved = window.pageManager;
        window.pageManager = undefined;
        const f = new window.ProjectsPageManager();
        await f.init();
        window.pageManager = saved;
        m.projectsPageManager = f;
        window.__ppm = f;
    });
    await showAllProjects(page);
}

async function setGameUrl(page, game, path) {
    await page.evaluate(({ game, path }) => {
        const url = location.origin + path;
        const m = window.pageManager || (window.app && window.app.pageManager);
        if (m && m.gameAssets[game]) m.gameAssets[game].url = url;
        if (window.__ppm) window.__ppm.gameAssets[game].url = url;
    }, { game, path });
}

const OPENER = '.project-card .game-launch-btn[data-game="snake"]';
const stubGame = (page) => page.route('https://mrcargon.github.io/game-snake/**', (r) => r.fulfill({
    contentType: 'text/html', body: '<!doctype html><button id="in-game">in game</button>',
}));

for (const mode of ['normal', 'fallback']) {
    // ------------------------------------------------------------ F05
    test(`F05 ${mode}: closing a game while its load check is pending shows no error and keeps focus`, async ({ page }) => {
        await openProjects(page);
        if (mode === 'fallback') await useFallbackManager(page);
        await setGameUrl(page, 'snake', '/src/components/pages/aboutPage.html?f05');
        let releaseHead;
        const headSeen = new Promise((seen) => {
            page.route('**/aboutPage.html?f05', async (r) => {
                if (r.request().method() !== 'HEAD') return r.continue();
                seen();
                await new Promise((res) => { releaseHead = res; });
                await r.fulfill({ status: 404, body: '' });
            });
        });
        await page.evaluate(() => {
            window.__errors = 0;
            const P = window.ProjectsPageManager;
            const orig = P.renderGameLoadError;
            P.renderGameLoadError = function (...a) { window.__errors++; return orig.apply(this, a); };
        });
        const opener = page.locator(OPENER);
        await opener.focus();
        await opener.click();
        await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 10000 });
        await headSeen;
        await page.click('#game-container [data-action="close-game"]');
        releaseHead();                                   // the check fails just after the close
        await page.waitForTimeout(1200);
        expect(await page.evaluate(() => window.__errors)).toBe(0);
        await expect(page.locator('.game-load-error')).toHaveCount(0);
        expect(await page.evaluate(() => !!document.activeElement.closest('#snake-game'))).toBe(true);
    });

    // ------------------------------------------------------------ A01
    for (const open of ['Enter', 'click']) test(`A01 ${mode}: Escape right after opening (${open}) returns focus to the enabled opener`, async ({ page }) => {
        await stubGame(page);
        await openProjects(page);
        if (mode === 'fallback') await useFallbackManager(page);
        const opener = page.locator(OPENER);
        await opener.focus();
        if (open === 'Enter') await page.keyboard.press('Enter'); else await opener.click();
        await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 10000 });
        await page.waitForTimeout(80);
        await page.keyboard.press('Escape');
        await expect(page.locator('#game-container.active')).toHaveCount(0);
        const st = await opener.evaluate((b) => ({ focused: document.activeElement === b, disabled: b.disabled,
            active: document.activeElement ? document.activeElement.outerHTML.slice(0, 60) : null }));
        expect(st.disabled).toBe(false);
        expect(st.focused, `focus is on ${st.active}`).toBe(true);
    });

    for (const how of ['disabled', 'visibility hidden']) test(`A01 ${mode}: an opener that cannot take focus (${how}) is skipped for the next target`, async ({ page }) => {
        await stubGame(page);
        await openProjects(page);
        if (mode === 'fallback') await useFallbackManager(page);
        const opener = page.locator(OPENER);
        await opener.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 10000 });
        await page.waitForTimeout(1200);
        // On screen (it has a layout box) but unable to take focus. !important: the card's
        // entry animation would otherwise override an inline visibility.
        await opener.evaluate((b, how) => {
            if (how === 'disabled') { b.disabled = true; return; }
            b.style.setProperty('visibility', 'hidden', 'important');   // (CSP blocks <style>)
        }, how);
        await page.waitForTimeout(800);   // let any visibility transition finish
        await page.keyboard.press('Escape');
        await expect(page.locator('#game-container.active')).toHaveCount(0);
        const where = await page.evaluate(() => {
            const a = document.activeElement;
            return { inCard: !!(a && a.closest('#snake-game')), tag: a ? a.outerHTML.slice(0, 70) : null };
        });
        console.log('A01 skip: focus on', where.tag);
        expect(where.inCard, `focus is on ${where.tag}`).toBe(true);
    });

    // ------------------------------------------------------------ A02
    for (const how of ['visibility hidden', 'inert']) {
        test(`A02 ${mode}: Tab with no usable control (${how}) moves focus to the dialog`, async ({ page }) => {
            await stubGame(page);
            await openProjects(page);
            if (mode === 'fallback') await useFallbackManager(page);
            await page.locator(OPENER).click();
            await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 10000 });
            await page.waitForTimeout(800);
            await page.evaluate((how) => {
                const c = document.getElementById('game-container');
                if (how === 'inert') for (const k of c.children) k.inert = true;
                else for (const k of c.querySelectorAll('*')) k.style.setProperty('visibility', 'hidden', 'important');
                document.activeElement && document.activeElement.blur();
            }, how);
            await page.waitForTimeout(800);   // let any visibility transition finish
            await page.evaluate(() => document.activeElement && document.activeElement.blur());
            expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
            await page.keyboard.press('Tab');
            const st = await page.evaluate(() => {
                const c = document.getElementById('game-container');
                const a = document.activeElement;
                return { inside: c.contains(a), tag: a ? a.tagName + '#' + a.id : null };
            });
            expect(st.inside, `focus is on ${st.tag}`).toBe(true);
        });
    }
}
