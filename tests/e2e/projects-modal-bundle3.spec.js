import { test, expect } from '@playwright/test';

/**
 * Projects modal + game modal fixes (Astra review, bundle 3).
 *   1. The details modal's Close button is clickable at desktop and phone sizes.
 *   3. Live Demo / View Code open each project's own link.
 *   4. A game frame that fails to load shows an error, and success is logged only
 *      after a real load (both launchers: PageManager, and ProjectsPageManager's fallback).
 *   5. The game modal traps keyboard focus and gives it back on close.
 * Game URLs are pointed at this test server or answered by page.route, so nothing
 * here depends on the real game sites being up.
 */
test.describe.configure({ timeout: 180000 });

async function openProjects(page) {
    await page.goto('/#projects');
    await expect(page.locator('.project-grid')).toBeVisible({ timeout: 60000 });
    await page.waitForFunction(() => {
        const m = window.pageManager || (window.app && window.app.pageManager);
        return !!(m && m.projectsPageManager && m._singletonSetup && m._singletonSetup.gameLauncher);
    }, null, { timeout: 30000 });
}

async function showAllProjects(page) {
    await page.click('#current-filter-btn');
    await page.click('.inline-filter-btn[data-category="all"]');
    await page.waitForTimeout(500);
    // The dropdown stays open on desktop; close it so it covers nothing.
    await page.evaluate(() => document.body.click());
    await page.waitForTimeout(200);
}

async function openDetails(page, project) {
    await page.click(`.view-details-btn[data-project="${project}"]`);
    await expect(page.locator('#project-info-modal.active')).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(350);
}

/** Put the page into ProjectsPageManager's fallback mode (no PageManager launcher). */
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
}

/** Point one game at `path` on this server, for whichever launcher is in use. */
async function setGameUrl(page, game, path) {
    await page.evaluate(({ game, path }) => {
        const url = location.origin + path;
        const m = window.pageManager || (window.app && window.app.pageManager);
        if (m && m.gameAssets[game]) m.gameAssets[game].url = url;
        if (window.__ppm) window.__ppm.gameAssets[game].url = url;
    }, { game, path });
}

// console.log is muted on the site unless debug logging is on (src/utils/DebugLog.js),
// so turn it on: otherwise "no success line" would pass without proving anything.
async function collectConsole(page) {
    await page.addInitScript(() => localStorage.setItem('mrcargon.debug', '1'));
    const lines = [];
    page.on('console', (m) => lines.push(m.text()));
    return lines;
}

// ---------------------------------------------------------------- 1. Close button
for (const vp of [
    { width: 1280, height: 720 }, { width: 1366, height: 768 },
    { width: 1920, height: 1080 }, { width: 390, height: 844 },
]) {
    test(`details modal Close is clickable at ${vp.width}x${vp.height}`, async ({ page }) => {
        await page.setViewportSize(vp);
        await openProjects(page);
        await openDetails(page, 'solar-system');
        const close = page.locator('#project-info-modal [data-action="close-project-info"]');
        const onTop = await close.evaluate((b) => {
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return { ok: !!hit && b.contains(hit), hit: hit ? hit.outerHTML.slice(0, 80) : null };
        });
        expect(onTop.ok, `element on top of Close: ${onTop.hit}`).toBe(true);
        await close.click({ timeout: 5000 });       // a real click; fails if something intercepts it
        await expect(page.locator('#project-info-modal.active')).toHaveCount(0);
    });
}

// ---------------------------------------------------------------- 3. Project links
const REPO = 'https://github.com/MrCargon/MrCargon.github.io';
const EXPECTED = {
    'barista-game': { code: 'https://github.com/MrCargon/game-barista', play: 'barista' },
    'snake-game': { code: 'https://github.com/MrCargon/game-snake', play: 'snake' },
    'tictactoe-game': { code: 'https://github.com/MrCargon/game-tictactoe', play: 'tictactoe' },
    'portfolio-site': { code: REPO, demo: '#main' },
    'solar-system': { code: `${REPO}/tree/main/src/components/simulation`, demo: '#main' },
    'unknown-underworld': {},                       // private: no code or demo button
    'life-sim': { code: `${REPO}/blob/main/src/components/pages/LifePage.js`, demo: '#life' },
};

test('every project modal opens its own code link (and no wrong ones)', async ({ page }) => {
    await page.addInitScript(() => {
        window.__opened = [];
        window.open = (u) => { window.__opened.push(String(u)); return null; };
    });
    await openProjects(page);
    await showAllProjects(page);
    const cards = await page.$$eval('.project-card', (els) => els.map((e) => e.id));
    expect(cards.sort()).toEqual(Object.keys(EXPECTED).sort());   // a new card needs a row here

    for (const [id, want] of Object.entries(EXPECTED)) {
        await openDetails(page, id);
        const modal = page.locator('#project-info-content');
        await expect(modal.locator('[data-link="view-code"]')).toHaveCount(want.code ? 1 : 0);
        await expect(modal.locator('[data-action="live-demo"]')).toHaveCount(want.demo ? 1 : 0);
        await expect(modal.locator(`[data-action="play-game"]`)).toHaveCount(want.play ? 1 : 0);
        if (want.play) await expect(modal.locator(`[data-modal-game="${want.play}"]`)).toHaveCount(1);
        if (want.code) {
            // A plain link since Astra bundle 5 (F07): its own href, opened by the click.
            const a = modal.locator('[data-link="view-code"]');
            expect(await a.evaluate((el) => [el.tagName, el.href, el.target, el.rel]), id)
                .toEqual(['A', want.code, '_blank', 'noopener noreferrer']);
        } else {
            await expect(modal.locator('.modal-project-note')).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
    }
});

for (const id of ['solar-system', 'life-sim']) {
    test(`Live Demo on ${id} opens its page`, async ({ page }) => {
        await openProjects(page);
        await showAllProjects(page);
        await openDetails(page, id);
        await page.locator('#project-info-content [data-action="live-demo"]').click();
        await expect.poll(() => page.evaluate(() => location.hash)).toBe(EXPECTED[id].demo);
        await expect(page.locator('#project-info-modal.active')).toHaveCount(0);
    });
}

// ---------------------------------------------------------------- 4. Broken game frame
async function launchSnake(page) {
    await page.click('.project-card .game-launch-btn[data-game="snake"]');
    await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 10000 });
}

for (const mode of ['normal', 'fallback']) {
    test(`${mode}: a game frame that 404s shows an error and logs no success`, async ({ page }) => {
        const lines = await collectConsole(page);
        await openProjects(page);
        if (mode === 'fallback') await useFallbackManager(page);
        await showAllProjects(page);
        await setGameUrl(page, 'snake', '/no-such-game-bundle3/');
        await launchSnake(page);
        await expect(page.locator('#game-content .game-load-error')).toBeVisible({ timeout: 25000 });
        await expect(page.locator('#game-content .game-load-error [data-game-retry]')).toBeVisible();
        expect(lines.filter((l) => /snake game (loaded|launched successfully)/.test(l))).toEqual([]);
        expect(lines.some((l) => /snake game failed to load/.test(l))).toBe(true);
    });

    test(`${mode}: a game frame that loads logs success and shows no error (control)`, async ({ page }) => {
        const lines = await collectConsole(page);
        await openProjects(page);
        if (mode === 'fallback') await useFallbackManager(page);
        await showAllProjects(page);
        await setGameUrl(page, 'snake', '/src/components/pages/aboutPage.html');   // any real page on this server
        await launchSnake(page);
        await expect.poll(() => lines.some((l) => /snake game (loaded|launched successfully)/.test(l)),
            { timeout: 25000 }).toBe(true);
        await expect(page.locator('#game-content .game-load-error')).toHaveCount(0);
        await expect(page.locator('#game-content iframe')).toHaveCount(1);
    });
}

// ---------------------------------------------------------------- 5. Focus trap
for (const mode of ['normal', 'fallback']) {
    test(`${mode}: game modal keeps focus inside and returns it on Escape`, async ({ page }) => {
        // A stand-in game on the real (cross-origin) game URL, with something focusable.
        await page.route('https://mrcargon.github.io/game-snake/**', (r) => r.fulfill({
            contentType: 'text/html', body: '<!doctype html><button id="in-game">in game</button>',
        }));
        await openProjects(page);
        if (mode === 'fallback') await useFallbackManager(page);
        await showAllProjects(page);
        const opener = page.locator('.project-card .game-launch-btn[data-game="snake"]');
        await opener.focus();
        await launchSnake(page);

        const inside = () => page.evaluate(() =>
            document.getElementById('game-container').contains(document.activeElement));
        await expect.poll(inside).toBe(true);           // focus moved into the modal
        for (let i = 0; i < 7; i++) {
            await page.keyboard.press('Tab');
            await page.waitForTimeout(60);
            expect(await inside(), `after Tab #${i + 1}`).toBe(true);
        }
        for (let i = 0; i < 7; i++) {
            await page.keyboard.press('Shift+Tab');
            await page.waitForTimeout(60);
            expect(await inside(), `after Shift+Tab #${i + 1}`).toBe(true);
        }

        await page.locator('#game-container [data-action="close-game"]').focus();
        await page.keyboard.press('Escape');
        await expect(page.locator('#game-container.active')).toHaveCount(0);
        await expect.poll(() => opener.evaluate((b) => document.activeElement === b)).toBe(true);
    });
}

test('game opened from the details modal returns focus to the card on close', async ({ page }) => {
    await page.route('https://mrcargon.github.io/game-snake/**', (r) => r.fulfill({
        contentType: 'text/html', body: '<!doctype html><p>game</p>',
    }));
    await openProjects(page);
    await showAllProjects(page);
    await openDetails(page, 'snake-game');
    await page.click('#project-info-content [data-action="play-game"]');
    await expect(page.locator('#game-container.active')).toBeVisible({ timeout: 10000 });
    await page.click('#game-container [data-action="close-game"]');
    await expect(page.locator('#game-container.active')).toHaveCount(0);
    // The modal's own button is gone by now, so focus lands on the game's card.
    await expect.poll(() => page.evaluate(() =>
        !!document.activeElement && !!document.activeElement.closest('#snake-game'))).toBe(true);
});
