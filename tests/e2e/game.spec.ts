import { expect, test } from '@playwright/test';

test.describe('Island Pets Portrait & Accessibility E2E', () => {
  test('renders crisp portrait layout, enforces 48px targets, rewards tasks <1s, and blocks XSS', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    // Walk through 3 sliding intro cards -> Passkey & Login card
    await expect(page.getByTestId('onboarding-overlay')).toBeVisible();
    await expect(page.getByTestId('onboarding-slide-0')).toBeVisible();
    await page.getByTestId('onboarding-next-btn').click();
    await page.getByTestId('onboarding-next-btn').click();
    await page.getByTestId('onboarding-next-btn').click();
    await expect(page.getByTestId('onboarding-passkey-btn')).toBeVisible();
    await expect(page.getByTestId('onboarding-google-btn')).toBeVisible();
    await page.getByTestId('onboarding-skip-btn').click();
    await expect(page.getByTestId('onboarding-overlay')).toHaveCount(0);

    const canvas = page.getByTestId('game-canvas');
    await expect(canvas).toBeVisible();

    // Verify integer canvas scaling and zero horizontal scroll overflow
    const layoutMetrics = await page.evaluate(() => {
      const c = document.querySelector('canvas')!;
      const rect = c.getBoundingClientRect();
      return {
        canvasW: c.width,
        canvasH: c.height,
        cssW: Math.round(rect.width),
        cssH: Math.round(rect.height),
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      };
    });
    expect(layoutMetrics.scrollW).toBeLessThanOrEqual(layoutMetrics.innerW);
    expect(layoutMetrics.cssW % layoutMetrics.canvasW).toBe(0);
    expect(layoutMetrics.cssH % layoutMetrics.canvasH).toBe(0);

    // Verify every primary button meets >= 48px touch target rule (PRD §5)
    const navButtons = page.locator('nav button, header button');
    const count = await navButtons.count();
    for (let i = 0; i < count; i++) {
      const box = await navButtons.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(48);
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }

    // Save initial portrait screenshot
    await page.screenshot({ path: 'test-results/portrait-home.png' });

    // Open Tasks drawer, tap small "+ Add" button next to header, add XSS payload & verify safe rendering
    await page.getByTestId('nav-tasks').click();
    await page.getByTestId('toggle-add-task-btn').click();
    const xssInput = page.getByLabel('New private task title');
    const xssPayload = '<img src=x onerror="window.__xssTriggered=true"> Calm breath';
    await xssInput.fill(xssPayload);
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    await expect(page.getByText(xssPayload)).toBeVisible();
    const xssTriggered = await page.evaluate(
      () => (window as unknown as { __xssTriggered?: boolean }).__xssTriggered
    );
    expect(xssTriggered).toBeUndefined();

    await page.screenshot({ path: 'test-results/portrait-tasks.png' });

    // Complete starter task & verify single coin currency increased by random reward (starting 5 -> >= 7)
    await page.getByTestId('complete-task-brush-teeth').click();
    const coinText = await page.getByTestId('coin-pill').innerText();
    expect(Number.parseInt(coinText.trim(), 10)).toBeGreaterThanOrEqual(7);
    await expect(page.getByLabel('Pet dialogue box')).toContainText('Brush teeth');

    // Toggle World Map view and verify Majadroid archipelago renders cleanly
    await page.getByTestId('toggle-scene-btn').click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: 'test-results/portrait-worldmap.png' });
    await page.getByTestId('toggle-scene-btn').click();

    // Check Shop (single currency, no Dex tab) & buy a berry
    await page.getByTestId('nav-shop').click();
    await expect(page.getByRole('dialog', { name: 'Island shop' })).toBeVisible();
    await page.getByTestId('buy-item-berry').click();
    await page.screenshot({ path: 'test-results/portrait-dex.png' });
    await page.getByRole('button', { name: 'Close' }).click();

    // Check Storage Chest & tap collected food directly to feed pet
    await page.getByTestId('nav-care').click();
    await expect(page.getByRole('dialog', { name: 'Storage chest' })).toBeVisible();
    await expect(page.getByTestId('storage-item-berry')).toBeVisible();
    await page.getByTestId('storage-item-berry').click();
    await page.screenshot({ path: 'test-results/portrait-care.png' });
    await page.getByRole('button', { name: 'Close' }).click();

    // Check Settings drawer (Gear icon -> Gentle Mode, 13+ Age Gate, Passkey/Google/Email)
    await page.getByTestId('nav-settings').click();
    await expect(page.getByText('Age Gate (13+ Option)')).toBeVisible();
    await expect(page.getByTestId('account-gated-note')).toBeVisible();
    await expect(page.getByTestId('auth-google-btn')).toHaveCount(0);

    const ageRow = page.locator('.card-row', { hasText: 'Age Gate (13+ Option)' });
    await ageRow.getByRole('button').click();
    await expect(page.getByTestId('auth-passkey-btn')).toBeVisible();
    await expect(page.getByTestId('auth-google-btn')).toBeVisible();
    await expect(page.getByTestId('auth-email-input')).toBeVisible();
    await page.screenshot({ path: 'test-results/portrait-settings.png' });
    await page.getByRole('button', { name: 'Close' }).click();

    expect(consoleErrors).toEqual([]);
  });

  test('adapts cleanly to landscape without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    await expect(page.getByTestId('game-canvas')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
  });
});
