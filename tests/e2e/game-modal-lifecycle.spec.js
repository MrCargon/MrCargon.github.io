import { test, expect } from '@playwright/test';

/**
 * Game modal + repeat-visit lifecycle (Astra review, bundle 1).
 *
 * Two managers can drive the game modal. PageManager launches games whenever it is
 * loaded (the normal path); ProjectsPageManager launches them only when PageManager's
 * launcher is missing (its fallback mode). Tests marked "fallback" build that mode on
 * purpose: they remove PageManager's launcher and start a fresh ProjectsPageManager, so
 * the fallback code is exercised for real instead of being skipped.
 */
test.describe.configure({ timeout: 180000 });

const PM = () => window.pageManager || (window.app && window.app.pageManager);

async function openProjects(page) {
    await page.goto('/#projects');
    // A cold first load occasionally leaves the projects section hidden (seen in this
    // suite and others, unrelated to the game modal); one reload gets past it.
    const grid = page.locator('.project-grid');
    if (!(await grid.isVisible().catch(() => false))) {
        try { await grid.waitFor({ state: 'visible', timeout: 30000 }); }
        catch { await page.reload(); }
    }
    await expect(grid).toBeVisible({ timeout: 60000 });
    await page.waitForFunction(() => {
        const m = window.pageManager || (window.app && window.app.pageManager);
        return !!(m && m.projectsPageManager);
    }, null, { timeout: 30000 });
    await showAllProjects(page);
}

// Snake/TicTacToe are not in the default "Featured" set.
async function showAllProjects(page) {
    await page.click('#current-filter-btn');
    await page.click('.inline-filter-btn[data-category="all"]');
    await page.waitForTimeout(500);
}

/** Put the Projects page into ProjectsPageManager's fallback mode (no PageManager launcher). */
async function useFallbackManager(page) {
    await page.evaluate(async () => {
        const m = window.pageManager || (window.app && window.app.pageManager);
        document.removeEventListener('click', m._boundHandlers.gameLaunchHandler);
        m.projectsPageManager.cleanup();
        const saved = window.pageManager;
        window.pageManager = undefined;           // setupGameSystem() sees no PageManager
        const f = new window.ProjectsPageManager();
        await f.init();
        window.pageManager = saved;
        m.projectsPageManager = f;                // navigation cleans this one up
        window.__ppm = f;
    });
    await showAllProjects(page);   // the new manager starts on "Featured" again
}

async function openDetails(page, project) {
    await page.click(`.view-details-btn[data-project="${project}"]`);
    await expect(page.locator('#project-info-modal.active')).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(350);
}

async function closeDetails(page) {
    // Escape, not the Close button: at 1280x720 the filter button sits on top of the
    // modal's Close button and takes the click (separate, known layout issue).
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
}

async function gameShown(page) {
    return page.evaluate(() => ({
        active: !!document.getElementById('game-container')?.classList.contains('active'),
        iframe: !!document.querySelector('#game-content iframe'),
    }));
}

test('modal Play Game launches the game (normal path, one launch only)', async ({ page }) => {
    await openProjects(page);
    await openDetails(page, 'snake-game');
    await page.click('#project-info-content [data-action="play-game"]');
    await page.waitForTimeout(1200);
    const s = await gameShown(page);
    expect(s.active, 'game modal open').toBe(true);
    expect(s.iframe, 'game frame present').toBe(true);
    const ppmActive = await page.evaluate(() => (window.pageManager).projectsPageManager.activeGame);
    expect(ppmActive, 'ProjectsPageManager did not launch a second copy').toBeNull();
});

test('fallback: modal Play Game launches the game', async ({ page }) => {
    await openProjects(page);
    await useFallbackManager(page);
    await openDetails(page, 'snake-game');
    await page.click('#project-info-content [data-action="play-game"]');
    await page.waitForTimeout(1200);
    const s = await gameShown(page);
    expect(s.active, 'game modal open').toBe(true);
    expect(s.iframe, 'game frame present').toBe(true);
});

test('project modal handlers do not pile up across openings', async ({ page, context }) => {
    // View Code is a plain link since Astra bundle 5 (F07): count the tabs it opens.
    await context.route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'repo' }));
    await openProjects(page);
    await page.evaluate(() => { window.__opens = 0; window.open = () => { window.__opens++; return null; }; });
    for (let i = 0; i < 5; i++) {
        await openDetails(page, 'snake-game');
        await closeDetails(page);
    }
    await openDetails(page, 'snake-game');
    let tabs = 0;
    context.on('page', () => { tabs++; });
    await page.click('#project-info-content [data-link="view-code"]');
    await page.waitForTimeout(1200);
    expect(tabs + await page.evaluate(() => window.__opens), 'View Code opens one tab').toBe(1);
});

test('fallback: Escape handlers do not pile up, external game close clears state', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openProjects(page);
    await useFallbackManager(page);
    for (let i = 0; i < 3; i++) {
        await page.click('[data-game="snake"]');
        await page.waitForTimeout(400);
        expect((await gameShown(page)).iframe, `launch ${i + 1} shows the game`).toBe(true);
        await page.click('#game-container [data-action="close-game"]');
        await page.waitForTimeout(1100);   // past the button's 1 s re-enable
        expect(await page.evaluate(() => window.__ppm.activeGame), 'close clears activeGame').toBeNull();
    }
    const calls = await page.evaluate(async () => {
        let n = 0; const orig = window.__ppm.closeGame.bind(window.__ppm);
        window.__ppm.closeGame = () => { n++; return orig(); };
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((r) => setTimeout(r, 50));
        return n;
    });
    expect(calls, 'Escape with no game open does nothing').toBe(0);
    expect(errors).toEqual([]);
});

test('fallback: cleanup with a game open throws nothing later', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openProjects(page);
    await useFallbackManager(page);
    await page.click('[data-game="snake"]');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__ppm.cleanup());
    await page.waitForTimeout(700);
    expect(errors, 'no delayed null-reference').toEqual([]);
});

test('fallback: a pending modal launch does not revive after navigation', async ({ page }) => {
    await openProjects(page);
    await useFallbackManager(page);
    await openDetails(page, 'snake-game');
    await page.click('#project-info-content [data-action="play-game"]');
    await page.evaluate(() => (window.pageManager).navigateToPage('about', true));
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({
        page: (window.pageManager).currentPage,
        launched: window.__ppm.activeGame,
        active: !!document.querySelector('#game-container.active'),
    }));
    expect(r.page).toBe('about');
    expect(r.launched, 'no game launched after leaving').toBeNull();
    expect(r.active, 'no game modal after leaving').toBe(false);
});

test('closing one game does not erase the next one opened quickly', async ({ page }) => {
    await openProjects(page);
    await page.click('[data-game="snake"]');
    await page.waitForTimeout(500);
    await page.click('#game-container [data-action="close-game"]');
    await page.waitForTimeout(120);
    await page.evaluate(() => (window.pageManager).launchGame('tictactoe'));
    await page.waitForTimeout(600);
    const s = await gameShown(page);
    expect(s.active, 'second game still open').toBe(true);
    expect(s.iframe, 'second game still has its frame').toBe(true);
});

test('Escape pressed inside a same-origin game frame closes the game', async ({ page }) => {
    await openProjects(page);
    // Stand-in for the live site, where the games share the portfolio's origin.
    await page.evaluate(() => { (window.pageManager).gameAssets.snake.url = '/src/components/pages/aboutPage.html'; });
    await page.click('[data-game="snake"]');
    const frame = page.frameLocator('#game-content iframe');
    await frame.locator('body').waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    await frame.locator('body').click({ position: { x: 20, y: 20 } });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window.pageManager).activeGame), 'game closed').toBeNull();
});

test('a game always has a visible close control, even if the markup lost it', async ({ page }) => {
    await openProjects(page);
    await page.evaluate(() => document.querySelector('#game-container [data-action="close-game"]').remove());
    await page.click('[data-game="snake"]');
    await page.waitForTimeout(700);
    const close = page.locator('#game-container [data-action="close-game"]');
    await expect(close).toBeVisible();
    await close.click();
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window.pageManager).activeGame), 'close control works').toBeNull();
    // Escape works too.
    await page.click('[data-game="snake"]');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window.pageManager).activeGame), 'Escape works').toBeNull();
});

test('a game with no header at all still gets a clickable close control', async ({ page }) => {
    await openProjects(page);
    await page.evaluate(() => document.querySelector('#game-container > .panel-header').remove());
    await page.click('[data-game="snake"]');
    await page.waitForTimeout(700);
    const close = page.locator('#game-container [data-action="close-game"]');
    await expect(close).toBeVisible();
    await close.click({ timeout: 5000 });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window.pageManager).activeGame), 'close control works').toBeNull();
});

test.describe('phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test('phone: modal Play Game opens the game with the close button on screen', async ({ page }) => {
        await openProjects(page);
        await openDetails(page, 'snake-game');
        await page.locator('#project-info-content [data-action="play-game"]').click();
        await page.waitForTimeout(1200);
        const s = await gameShown(page);
        expect(s.active).toBe(true);
        expect(s.iframe).toBe(true);
        const box = await page.locator('#game-container [data-action="close-game"]').boundingBox();
        expect(box, 'close button laid out').not.toBeNull();
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
        expect(box.y + box.height).toBeLessThanOrEqual(844);
        await page.locator('#game-container [data-action="close-game"]').click();
        await page.waitForTimeout(300);
        expect((await gameShown(page)).active, 'closed').toBe(false);
    });

    test('phone: planet arrows and the time toggle still work after returning to Main', async ({ page }) => {
        await page.goto('/#main');
        await page.waitForFunction(() => !!(window.spaceEnvironment && window.spaceEnvironment.timeControlUI),
            null, { timeout: 60000 });
        await page.waitForTimeout(3000);
        const probe = () => page.evaluate(async () => {
            const m = window.pageManager || (window.app && window.app.pageManager);
            const sel = document.querySelector('.planet-selector');
            sel.scrollLeft = 0;
            await new Promise((r) => setTimeout(r, 100));
            document.querySelector('.scroll-indicator.right').click();
            await new Promise((r) => setTimeout(r, 900));
            let toggles = 0; const orig = m.toggleTimeControls.bind(m);
            m.toggleTimeControls = () => { toggles++; return orig(); };
            document.getElementById('toggle-time-controls').click();
            m.toggleTimeControls = orig;
            return { scrolled: sel.scrollLeft, toggles, overflow: sel.scrollWidth > sel.clientWidth };
        });
        const first = await probe();
        expect(first.overflow, 'phone planet row overflows (control)').toBe(true);
        expect(first.scrolled, 'first visit: arrow scrolls').toBeGreaterThan(0);
        expect(first.toggles, 'first visit: time toggle bound').toBe(1);

        await page.evaluate(() => (window.pageManager).navigateToPage('projects', true));
        await page.waitForTimeout(1500);
        await page.evaluate(() => (window.pageManager).navigateToPage('main', true));
        await page.waitForTimeout(3000);

        const second = await probe();
        expect(second.scrolled, 'second visit: arrow scrolls').toBeGreaterThan(0);
        expect(second.toggles, 'second visit: time toggle bound once').toBe(1);
    });
});
