import { test, expect } from '@playwright/test';

/**
 * Astra seam review, bundle 5 (leftovers of aba6f98..c03ca99 after bundle 4).
 *   HARD  the 15 s startup hard stop also holds when a deferred script stalls (that
 *         blocks DOMContentLoaded, where the old clock started).
 *   MODAL the project details modal keeps focus inside, gives it back on close, and is
 *         named by the project's own title.
 *   F07   View Code is a real link: nothing opens later from a page already left.
 *   A04   Escape inside the game frame closes the fallback launcher's game too.
 *   A05   reduced motion: planet-selector arrows scroll instantly; cosmology features
 *         and the alternative backdrop scenes hold still until the Time panel's Play.
 *   A06   planet statistics are a description list (dt/dd), not form labels.
 * (F09, Sun lookup case, is covered by tests/verify-planet-facts.cjs.)
 */
test.describe.configure({ timeout: 120000 });

// ---------------------------------------------------------------- HARD
test('HARD: a stalled deferred script cannot keep the overlay past the 15 s hard stop', async ({ page }) => {
    await page.addInitScript(() => {
        window.__overlayGoneAt = null;
        const t = setInterval(() => {
            const ov = document.getElementById('loading-screen');
            if (ov && getComputedStyle(ov).display === 'none') { window.__overlayGoneAt = performance.now(); clearInterval(t); }
        }, 10);
    });
    // Never answers: deferred scripts run in order, so DOMContentLoaded never fires.
    await page.route('**/src/components/pages/ProjectsPageManager.js', () => {});
    await page.goto('/#about', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__overlayGoneAt !== null, null, { timeout: 25000 });
    const st = await page.evaluate(() => ({
        gone: window.__overlayGoneAt,
        dcl: document.readyState,
        contentShown: !document.getElementById('content').classList.contains('hidden'),
    }));
    console.log(`HARD: overlay removed at ${Math.round(st.gone)} ms (readyState ${st.dcl})`);
    expect(st.dcl).toBe('interactive');           // the stall really held DOMContentLoaded
    expect(st.gone).toBeLessThanOrEqual(15300);
    expect(st.contentShown).toBe(true);
});

test('HARD: a normal load is not cut short by the early clock (overlay goes when the page is ready)', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/#projects');
    await expect(page.locator('#loading-screen')).toBeHidden({ timeout: 20000 });
    await expect(page.locator('.project-card').first()).toBeVisible();
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- project details modal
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

const DETAILS = '#snake-game .view-details-btn';

async function openDetails(page) {
    const btn = page.locator(DETAILS);
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#project-info-modal.active')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(700);
}

test('MODAL: details modal takes focus, keeps Tab inside, and gives focus back on Escape', async ({ page }) => {
    await openProjects(page);
    await openDetails(page);
    const inside = () => page.evaluate(() => document.getElementById('project-info-modal').contains(document.activeElement));
    expect(await inside(), 'focus moved into the modal').toBe(true);
    for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
        expect(await inside(), `Tab #${i + 1} stays inside`).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Shift+Tab');
        expect(await inside(), `Shift+Tab #${i + 1} stays inside`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#project-info-modal.active')).toHaveCount(0);
    expect(await page.locator(DETAILS).evaluate((b) => document.activeElement === b), 'focus back on View Details').toBe(true);
});

test('MODAL: the Close button also gives focus back', async ({ page }) => {
    await openProjects(page);
    await openDetails(page);
    await page.click('#project-info-modal [data-action="close-project-info"]');
    await expect(page.locator('#project-info-modal.active')).toHaveCount(0);
    expect(await page.locator(DETAILS).evaluate((b) => document.activeElement === b)).toBe(true);
});

test('MODAL: the details dialog is named by the project title', async ({ page }) => {
    await openProjects(page);
    await openDetails(page);
    const st = await page.evaluate(() => {
        const m = document.getElementById('project-info-modal');
        const ids = (m.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
        const name = ids.map((id) => (document.getElementById(id) || {}).textContent || '').join(' ').trim();
        return { name, title: document.querySelector('#snake-game h3').textContent.trim(), role: m.getAttribute('role') };
    });
    expect(st.role).toBe('dialog');
    expect(st.name).toBe(st.title);
});

// ---------------------------------------------------------------- F07
test('F07: View Code is a real link and nothing opens after navigating away', async ({ page, context }) => {
    await context.route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>repo' }));
    await openProjects(page);
    await openDetails(page);
    const link = page.locator('#project-info-modal .modal-project-actions >> text=View Code');
    const st = await link.evaluate((el) => {
        const a = el.closest('a');
        return a ? { href: a.href, target: a.target, rel: a.rel } : { tag: el.tagName };
    });
    expect(st).toEqual({ href: 'https://github.com/MrCargon/game-snake', target: '_blank', rel: 'noopener noreferrer' });

    // Behaviour: one tab, at once; then leave the page - no second tab turns up later.
    const popups = [];
    context.on('page', (p) => popups.push(p));
    await link.click();
    await page.waitForTimeout(300);
    expect(popups.length, 'opened at once').toBe(1);
    await page.evaluate(() => { location.hash = '#about'; });
    await page.waitForTimeout(1200);
    expect(popups.length, 'nothing more after navigation').toBe(1);
});

test('F07: View Code clicked then navigating away at once opens no delayed tab', async ({ page, context }) => {
    await context.route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>repo' }));
    await openProjects(page);
    await openDetails(page);
    const opened = [];
    context.on('page', () => opened.push(Date.now()));
    let navAt = 0;
    await page.locator('#project-info-modal .modal-project-actions >> text=View Code').click();
    navAt = Date.now();
    await page.evaluate(() => { location.hash = '#about'; });
    await page.waitForTimeout(1500);
    const late = opened.filter((t) => t > navAt + 100);
    expect(late.length, 'tab opened after the page was left').toBe(0);
});

// ---------------------------------------------------------------- A04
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
    await page.click('#current-filter-btn');
    await page.click('.inline-filter-btn[data-category="all"]');
    await page.waitForTimeout(500);
    await page.evaluate(() => document.body.click());
    await page.waitForTimeout(200);
}

for (const mode of ['normal', 'fallback']) {
    test(`A04 ${mode}: Escape pressed inside a same-origin game frame closes the game`, async ({ page }) => {
        await page.route('**/a04-game.html', (r) => r.fulfill({
            contentType: 'text/html', body: '<!doctype html><button id="in-game">in game</button>',
        }));
        await openProjects(page);
        if (mode === 'fallback') await useFallbackManager(page);
        await page.evaluate(() => {
            const url = location.origin + '/a04-game.html';
            const m = window.pageManager || (window.app && window.app.pageManager);
            if (m && m.gameAssets.snake) m.gameAssets.snake.url = url;
            if (window.__ppm) window.__ppm.gameAssets.snake.url = url;
        });
        await page.locator('.project-card .game-launch-btn[data-game="snake"]').click();
        await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 10000 });
        const frame = page.frameLocator('#game-content iframe');
        await frame.locator('#in-game').click();
        expect(await page.evaluate(() => document.activeElement && document.activeElement.tagName)).toBe('IFRAME');
        await page.keyboard.press('Escape');
        await expect(page.locator('#game-container.active')).toHaveCount(0, { timeout: 3000 });
    });
}

// ---------------------------------------------------------------- A05
async function bootMain(page, viewport) {
    if (viewport) await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#main');
    await page.waitForFunction(() => !!(window.spaceEnvironment && window.spaceEnvironment.initialized
        && window.pageManager && window.pageManager.spaceStatus === 'ready'), null, { timeout: 60000 });
    await page.waitForTimeout(1500);
}

/** The visitor's opt-in: open the Time panel (its action button) and press Play. */
async function pressPlay(page) {
    await page.locator('.action-btn[data-action="time"]').click({ force: true });
    await page.waitForTimeout(900);
    await page.locator('#time-play-pause').click({ force: true });
    await page.waitForTimeout(200);
}

for (const rm of ['reduce', 'no-preference']) {
    test(`A05: planet selector arrow scroll is ${rm === 'reduce' ? 'instant under reduced motion' : 'smooth otherwise (control)'}`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: rm });
        await page.goto('/#main');
        const sel = page.locator('.planet-selector');
        await expect(sel).toBeVisible({ timeout: 60000 });
        await page.waitForFunction(() => {
            const s = document.querySelector('.planet-selector');
            return s && s.scrollWidth > s.clientWidth + 50 && window.pageManager && window.pageManager.currentPage === 'main';
        }, null, { timeout: 30000 });
        await expect(page.locator('#loading-screen')).toBeHidden({ timeout: 20000 });
        await page.waitForTimeout(800);
        const res = await page.evaluate(() => new Promise((resolve) => {
            const s = document.querySelector('.planet-selector');
            const btn = document.querySelector('.scroll-indicator.right');
            const before = s.scrollLeft;
            btn.click();
            // Read in the next frame: instant scrolling is done, smooth has barely started.
            requestAnimationFrame(() => resolve({ before, after: s.scrollLeft, step: (s.querySelector('.planet-btn') || {}).offsetWidth }));
        }));
        console.log(`A05 scroll ${rm}:`, JSON.stringify(res));
        const moved = res.after - res.before;
        if (rm === 'reduce') expect(moved).toBeGreaterThanOrEqual(res.step);
        else expect(moved).toBeLessThan(res.step);
    });
}

test('A05: cosmology features hold still under reduced motion until Play', async ({ page }) => {
    await bootMain(page);
    expect(await page.evaluate(() => window.spaceEnvironment.timeManager.isPaused())).toBe(true);
    expect(await page.evaluate(() => window.spaceEnvironment.enableGravitationalWaves())).toBe(true);
    const t = () => page.evaluate(() => window.spaceEnvironment.cosmologyFeatures.gravitationalWaves.time);
    const a = await t();
    await page.waitForTimeout(1200);
    const b = await t();
    expect(b - a, 'waves advance while held').toBe(0);
    await pressPlay(page);
    expect(await page.evaluate(() => window.spaceEnvironment.timeManager.isPaused())).toBe(false);
    await page.waitForTimeout(1200);
    const c = await t();
    expect(c - b, 'Play opts in to motion').toBeGreaterThan(0.3);
});

test('A05: a held cosmic-scale jump lands at once instead of freezing mid-flight', async ({ page }) => {
    await bootMain(page);
    expect(await page.evaluate(() => window.spaceEnvironment.enableCosmicScale())).toBe(true);
    const st = await page.evaluate(async () => {
        const cs = window.spaceEnvironment.cosmologyFeatures.cosmicScale;
        // Enabling may start its own first jump: under reduced motion it lands at once too.
        for (let i = 0; i < 20 && cs.isTransitioning; i++) await new Promise((r) => setTimeout(r, 50));
        if (cs.isTransitioning) return { busy: true };
        const target = cs.currentLevel === 1 ? 2 : 1;
        const started = cs.setCosmicScaleLevel(target);
        await new Promise((r) => setTimeout(r, 600));
        return { target, current: cs.currentLevel, transitioning: cs.isTransitioning, started: started !== false };
    });
    console.log('A05 cosmic scale:', JSON.stringify(st));
    expect(st.started).toBe(true);
    expect(st.transitioning).toBe(false);
    expect(st.current).toBe(st.target);
});

for (const sceneId of ['scene-particles', 'scene-orbitals', 'scene-shapes']) {
    test(`A05: ${sceneId} backdrop holds still under reduced motion until Play`, async ({ page }) => {
        await bootMain(page, { width: 1280, height: 900 });
        const tab = page.locator('#camera-controls-popup .popup-tab');
        if (await tab.count()) await tab.first().click({ force: true });
        await page.waitForTimeout(400);
        await page.locator('#' + sceneId).click({ force: true });
        await page.waitForTimeout(1200);
        const snap = () => page.evaluate(() => {
            const se = window.spaceEnvironment;
            const sim = se._activeScene();
            const cam = sim && sim.camera ? sim.camera.position : null;
            const arr = sim._px || sim._phi || (sim._creatures && sim._creatures.map((c) => c.t + c.phase + c.pos[0]));
            let sum = 0;
            for (let i = 0; i < Math.min(arr.length, 500); i++) sum += arr[i] * (i + 1);
            return { mode: se.sceneMode, sum, cam: cam ? cam.x + cam.y * 7 + cam.z * 13 : 0 };
        });
        const a = await snap();
        expect(a.mode).not.toBe('solar');
        await page.waitForTimeout(1200);
        const b = await snap();
        expect(b.sum, 'simulation stepped while held').toBe(a.sum);
        expect(b.cam, 'camera drifted while held').toBe(a.cam);
        // The Time panel is solar-only (hidden over these scenes), so the opt-in is Play
        // pressed on the solar system; it carries over to the scene.
        await page.locator('#scene-solar').click({ force: true });
        await page.waitForTimeout(1200);
        await pressPlay(page);
        expect(await page.evaluate(() => window.spaceEnvironment.timeManager.isPaused())).toBe(false);
        // The Time panel now covers the controls popup: press the same button from script.
        await page.evaluate((id) => document.getElementById(id).click(), sceneId);
        await page.waitForTimeout(1200);
        const c = await snap();
        await page.waitForTimeout(1200);
        const d = await snap();
        expect(d.sum !== c.sum || d.cam !== c.cam, 'Play opts in to motion').toBe(true);
    });
}

// ---------------------------------------------------------------- A06
test('A06: planet statistics are a description list with the same look', async ({ page }) => {
    await page.goto('/#main');
    await expect(page.locator('#planet-diameter')).toBeAttached({ timeout: 60000 });
    const st = await page.evaluate(() => {
        const stats = document.querySelector('.planet-stats');
        const pairs = Array.from(stats.querySelectorAll('.stat-card')).map((c) => {
            const dt = c.querySelector('dt');
            const dd = c.querySelector('dd');
            return {
                dt: dt ? dt.textContent.trim() : null, dd: dd ? dd.id : null,
                dtColor: dt ? getComputedStyle(dt).color : null,
                dtBlock: dt ? getComputedStyle(dt).display : null,
                ddMargin: dd ? getComputedStyle(dd).marginLeft : null,
            };
        });
        return { tag: stats.tagName, labels: stats.querySelectorAll('label').length, pairs,
            listMargin: getComputedStyle(stats).marginTop };
    });
    expect(st.tag).toBe('DL');
    expect(st.labels).toBe(0);
    expect(st.pairs.map((p) => [p.dt, p.dd])).toEqual([
        ['Diameter', 'planet-diameter'], ['Distance from Sun', 'planet-distance'], ['Orbital Period', 'planet-orbital-period']]);
    for (const p of st.pairs) {
        expect(p.dtBlock).toBe('block');
        expect(p.ddMargin).toBe('0px');
        expect(p.dtColor).toBe(st.pairs[0].dtColor);
    }
    expect(st.listMargin).toBe('0px');
});
