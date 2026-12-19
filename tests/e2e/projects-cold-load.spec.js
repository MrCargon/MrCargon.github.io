import { test, expect } from '@playwright/test';

/**
 * Cold first load of /#projects (Astra review, bundle 3, item 2).
 * The projects section stayed hidden when startup was slow or broke: #content was only
 * un-hidden after the 3D scene was ready (up to ~30 s), and never if a startup script
 * failed. Fixed by bundle 2's startup changes (page never waits on the 3D backdrop,
 * overlay always lifts); this pins it from the projects side.
 */
test.describe.configure({ timeout: 120000 });

for (const mode of ['stalled 3D library', 'missing startup script']) {
    test(`cold load of #projects shows the projects with a ${mode}`, async ({ page }) => {
        if (mode === 'stalled 3D library') await page.route('https://cdn.jsdelivr.net/**', () => {});
        else await page.route('**/LoadingScreen.js', (r) => r.abort());
        await page.goto('/#projects', { waitUntil: 'commit' });
        await expect(page.locator('.project-grid')).toBeVisible({ timeout: 25000 });
        await expect(page.locator('.project-card').first()).toBeVisible();
    });
}
