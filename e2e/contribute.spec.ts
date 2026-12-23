import { test, expect } from '@playwright/test';

const FORM_URL = 'https://github.com/sraphaz/SacredChants/issues/new?template=new-chant.yml';

test.describe('Contribute', () => {
  test('página /contribute/ leva ao formulário do GitHub e ao guia', async ({ page }) => {
    await page.goto('/contribute/');
    await expect(page).toHaveTitle(/Contribute/);
    const cta = page.getByRole('link', { name: 'Open form on GitHub' });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', FORM_URL);
    await expect(cta).toHaveAttribute('target', '_blank');
    await page.getByRole('link', { name: /step-by-step guide/i }).click();
    await expect(page).toHaveURL(/\/contribute\/guide\//);
  });

  test('textos seguem o idioma escolhido', async ({ page }) => {
    await page.goto('/contribute/?lang=pt');
    await expect(page.getByRole('link', { name: 'Abrir formulário no GitHub' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open form on GitHub' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Guia passo a passo' })).toBeVisible();
  });

  for (const old of ['form', 'dashboard']) {
    test(`endereço antigo /contribute/${old}/ redireciona`, async ({ page }) => {
      await page.goto(`/contribute/${old}/`);
      await page.waitForURL(/\/contribute\/$/);
      await expect(page.locator('#contribute-form-cta')).toBeVisible();
    });
  }
});

test('editor de sincronia copia os tempos e abre o formulário de ajuste', async ({ page, context }) => {
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>GitHub</title>' })
  );
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/chants/hanuman-chalisa/?sync=1&edit=1&lang=en');
  await page.waitForFunction(() => 'SacredChantsSyncEditor' in window);
  const send = page.locator('#chant-sync-export-send');

  await send.dispatchEvent('click');
  await expect(page.locator('#chant-sync-editor-status')).toHaveText('No changes to submit');

  await page.evaluate(() =>
    (window as unknown as { SacredChantsSyncEditor: { nudge: (d: number) => void } }).SacredChantsSyncEditor.nudge(0.5)
  );
  const popupPromise = context.waitForEvent('page');
  await page.locator('#chant-sync-editor').hover();
  await page.locator('#chant-sync-rail-menu-btn').click();
  await send.click();
  const popup = await popupPromise;
  await popup.waitForURL(/github\.com/);
  const url = new URL(popup.url());
  expect(url.searchParams.get('template')).toBe('sync-fix.yml');
  expect(url.searchParams.get('slug')).toBe('hanuman-chalisa');
  await page.bringToFront();
  await expect(page.locator('#chant-sync-issue-link')).toHaveAttribute('href', url.href);
  const reopened = context.waitForEvent('page');
  await page.locator('#chant-sync-issue-link').click();
  await reopened;
  await page.bringToFront();
  const exported = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(exported.slug).toBe('hanuman-chalisa');
  expect(exported.diffs.length).toBeGreaterThan(0);
});
