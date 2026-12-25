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
