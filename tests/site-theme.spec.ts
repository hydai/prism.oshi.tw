import { expect, test } from '@playwright/test';
import { stubYouTubeIframeApi } from './helpers/fake-youtube';

for (const [device, width, prefix] of [['desktop', 1280, ''], ['mobile', 390, 'mobile-']] as const) {
  test(`archive controls follow the active palette on ${device}`, async ({ page }) => {
    await stubYouTubeIframeApi(page);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/mizuki');

    const timeline = page.getByTestId(`${prefix}view-toggle-timeline`);
    await expect(timeline).toBeVisible();
    await expect(timeline).toHaveCSS('font-size', '11px');
    await expect(timeline).toHaveCSS('border-radius', '28px');
    await expect(timeline).toHaveCSS('background-image', /linear-gradient/);
    const light = await timeline.evaluate(el => getComputedStyle(el).backgroundImage);

    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(timeline).not.toHaveCSS('background-image', light);
    await expect(timeline).toHaveCSS('background-image', /linear-gradient/);

    // A palette bound at :root can follow dark mode but miss a streamer's local overrides.
    await timeline.evaluate(el => el.style.setProperty('--accent-pink-light', '#123456'));
    await expect(timeline).toHaveCSS('background-image', /rgb\(18, 52, 86\)/);
  });
}

test('archive and queue share the 1024px desktop breakpoint', async ({ page, browserName }) => {
  await stubYouTubeIframeApi(page);
  await page.setViewportSize({ width: 1024, height: 900 });
  // Media queries use the browser's initial font size, independent of styles on html.
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page);
    await session.send('Page.setFontSizes', { fontSizes: { standard: 20 } });
  }
  await page.goto('/mizuki');
  await expect(page.getByTestId('performance-row').first()).toBeVisible();
  const playAll = page.getByTestId('desktop-play-all-button');
  await expect(playAll).toBeVisible();
  await playAll.click();
  await page.getByTestId('queue-button').click();
  await expect(page.getByTestId('queue-panel')).toBeVisible();

  await page.setViewportSize({ width: 1023, height: 900 });
  await expect(page.getByTestId('mobile-play-all-button')).toBeVisible();
  await expect(page.getByTestId('queue-panel-mobile')).toBeVisible();
});

test('the scrubber stays centered on the playback track', async ({ page }) => {
  await stubYouTubeIframeApi(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/mizuki');
  await expect(page.getByTestId('performance-row').first()).toBeVisible();
  await page.getByTestId('desktop-play-all-button').click();
  const track = page.getByRole('slider', { name: '播放進度' });
  await track.hover();
  const thumb = track.locator(':scope > :last-child');
  await expect(thumb).toHaveCSS('opacity', '1');
  const offset = await thumb.evaluate(el => {
    const dot = el.getBoundingClientRect();
    const bar = el.parentElement!.getBoundingClientRect();
    return dot.top + dot.height / 2 - (bar.top + bar.height / 2);
  });
  expect(Math.abs(offset)).toBeLessThan(1);
});

test.describe('archive actions on touch screens', () => {
  test.use({ hasTouch: true });

  for (const [width, prefix] of [[320, 'mobile-'], [1280, '']] as const) {
    test(`shows version actions without hover at ${width}px`, async ({ page }) => {
      await stubYouTubeIframeApi(page);
      await page.addInitScript(() => {
        localStorage.setItem('prism_mizuki_playlists', JSON.stringify([
          { id: 'touch', name: 'Test', createdAt: 1, updatedAt: 1, versions: [] },
        ]));
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/mizuki');
      expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);

      await page.getByTestId(`${prefix}view-toggle-grouped`).tap();
      await page.getByTestId('song-card').first().getByRole('button').first().tap();
      // On the last version the menu also has to clear the bottom of the card.
      const row = page.getByTestId('version-row').last();
      await row.evaluate(el => el.scrollIntoView({ block: 'center' }));
      const playlist = row.getByTestId('add-to-playlist-button');
      const like = row.getByTestId('like-button');
      for (const control of [
        row.getByTestId(`${prefix}play-button`), like, row.getByTestId('add-to-queue'),
        playlist, row.getByTitle('在 YouTube 開啟'),
      ]) {
        // Playwright's toBeVisible() accepts opacity: 0, including on a wrapper.
        expect(await control.evaluate(el => el.checkVisibility({ opacityProperty: true })), String(control)).toBe(true);
      }

      const title = await row.locator('p').evaluate(el => {
        const { bottom, right } = el.getBoundingClientRect();
        return { bottom, right };
      });
      const heart = await like.evaluate(el => {
        const { top, left } = el.getBoundingClientRect();
        return { top, left };
      });
      expect(title.bottom <= heart.top || title.right <= heart.left).toBe(true);
      await playlist.tap();
      await expect(row.getByTestId('playlist-dropdown')).toBeInViewport({ ratio: 1 });
      await row.getByTestId('playlist-option-touch').tap();
      await expect(page.getByText('已加入播放清單')).toBeVisible();
    });
  }

  test('shows timeline and queue actions on a wide touch screen', async ({ page }) => {
    await stubYouTubeIframeApi(page);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto('/mizuki');
    const row = page.getByTestId('performance-row').first();
    await expect(row.getByTestId('play-button')).toHaveCSS('opacity', '1');
    await expect(row.getByTestId('add-to-queue')).toHaveCSS('opacity', '1');
    await page.getByTestId('desktop-play-all-button').tap();
    await page.getByTestId('queue-button').tap();
    const item = page.getByTestId('queue-item').first();
    await expect(item.getByRole('button', { name: 'Remove from queue' })).toHaveCSS('opacity', '1');
  });
});

test('version actions respond to hover and keyboard focus on desktop', async ({ page }) => {
  await stubYouTubeIframeApi(page);
  await page.goto('/mizuki');
  await page.getByTestId('view-toggle-grouped').click();
  await page.getByTestId('song-card').first().getByRole('button').first().click();
  const row = page.getByTestId('version-row').first();
  const queue = row.getByTestId('add-to-queue');
  await expect(queue).toHaveCSS('opacity', '0');
  await row.hover();
  await expect(queue).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await expect(queue).toHaveCSS('opacity', '0');
  await queue.focus();
  await expect(queue).toHaveCSS('opacity', '1');
});
