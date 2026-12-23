import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePng = path.join(__dirname, 'fixtures', 'bug-report-sample.png');

/** Stub modern-screenshot so crop e2e does not depend on DOM rasterization quality. */
async function stubPageCapture(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const paint = () => {
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 700;
      const ctx = c.getContext('2d');
      if (!ctx) return c;
      ctx.fillStyle = '#1e3a5f';
      ctx.fillRect(0, 0, 900, 700);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(120, 140, 260, 180);
      return c;
    };
    // Available before bug-report.js loads capture lib.
    (
      window as unknown as {
        modernScreenshot: { domToCanvas: () => Promise<HTMLCanvasElement> };
      }
    ).modernScreenshot = {
      domToCanvas: async () => paint(),
    };
  });
}

/** The real GitHub is never contacted: the test only checks the address. */
async function stubGitHub(context: import('@playwright/test').BrowserContext) {
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>GitHub</title>' })
  );
}

test.describe('Visual bug reporter', () => {
  test('abre o painel sem exigir login; formulário editável', async ({ page }) => {
    await page.goto('/?lang=pt');
    await page.locator('#sc-bug-report-open').click();
    const dialog = page.locator('#sc-bug-report-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.locator('#sc-bug-report-title')).toBeVisible();
    await expect(page.locator('#sc-bug-report-description')).toBeVisible();
    await page.locator('#sc-bug-report-title').fill('Botão quebrado');
    await page.locator('#sc-bug-report-description').fill('O FAB cobre o conteúdo');
    await expect(page.locator('#sc-bug-report-title')).toHaveValue('Botão quebrado');
  });

  test('cancelar fecha sem exigir título', async ({ page }) => {
    await page.goto('/?lang=en');
    await page.locator('#sc-bug-report-open').click();
    await expect(page.locator('#sc-bug-report-dialog')).toBeVisible();
    await page.locator('#sc-bug-report-cancel').click();
    await expect(page.locator('#sc-bug-report-dialog')).toBeHidden();
  });

  test('upload de imagem mostra preview e NÃO abre o GitHub', async ({ page }) => {
    let githubOpened = false;
    page.context().on('page', () => (githubOpened = true));

    await page.goto('/?lang=pt');
    await page.locator('#sc-bug-report-open').click();
    await page.locator('#sc-bug-report-title').fill('Screenshot bug');
    await page.locator('#sc-bug-report-file').setInputFiles(fixturePng);

    const preview = page.locator('#sc-bug-report-preview');
    await expect(page.locator('#sc-bug-report-preview-wrap')).toBeVisible({ timeout: 10_000 });
    await expect(preview).toHaveAttribute('src', /data:image\//);
    await expect(page.locator('#sc-bug-report-title')).toHaveValue('Screenshot bug');
    expect(githubOpened).toBe(false);
  });

  test('seleção de região anexa preview e NÃO abre o GitHub', async ({ page }) => {
    let githubOpened = false;
    page.context().on('page', () => (githubOpened = true));
    await stubPageCapture(page);

    await page.goto('/?lang=pt');
    await page.locator('#sc-bug-report-open').click();
    await page.locator('#sc-bug-report-title').fill('Região selecionada');
    await page.locator('#sc-bug-report-description').fill('Área do header');
    await page.locator('#sc-bug-report-select').click();

    const overlay = page.locator('#sc-bug-report-crop-overlay');
    await expect(overlay).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('#sc-bug-report-dialog')).toBeHidden();

    const box = await overlay.boundingBox();
    expect(box).toBeTruthy();
    const x0 = box!.x + 100;
    const y0 = box!.y + 120;
    const x1 = box!.x + 320;
    const y1 = box!.y + 300;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps: 8 });
    await page.mouse.up();

    const preview = page.locator('#sc-bug-report-preview');
    await expect(page.locator('#sc-bug-report-dialog')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#sc-bug-report-preview-wrap')).toBeVisible({ timeout: 10_000 });
    await expect(preview).toHaveAttribute('src', /data:image\/png/);
    await expect(page.locator('#sc-bug-report-title')).toHaveValue('Região selecionada');
    await expect(page.locator('#sc-bug-report-description')).toHaveValue('Área do header');
    await expect(page.locator('#sc-bug-report-clear-image')).toBeVisible();
    expect(githubOpened).toBe(false);

    const attached = await page.evaluate(() => {
      const img = document.getElementById('sc-bug-report-preview') as HTMLImageElement | null;
      const src = img?.getAttribute('src') || '';
      return {
        hasDataUrl: src.startsWith('data:image/png;base64,'),
        payloadLen: src.length,
      };
    });
    expect(attached.hasDataUrl).toBe(true);
    expect(attached.payloadLen).toBeGreaterThan(80);
  });

  test('enviar abre o formulário do GitHub já preenchido e mantém o rascunho', async ({ page, context }) => {
    await stubGitHub(context);
    await page.goto('/?lang=pt');
    await page.locator('#sc-bug-report-open').click();
    await page.locator('#sc-bug-report-title').fill('Botão & quebrado');
    await page.locator('#sc-bug-report-description').fill('Detalhe do problema\nsegunda linha');
    const popupPromise = context.waitForEvent('page');
    await page.locator('#sc-bug-report-submit').click();

    const popup = await popupPromise;
    await popup.waitForURL(/github\.com/);
    const url = new URL(popup.url());
    expect(url.origin + url.pathname).toBe('https://github.com/sraphaz/SacredChants/issues/new');
    expect(url.searchParams.get('template')).toBe('bug-report.yml');
    expect(url.searchParams.get('title')).toBe('[Bug] Botão & quebrado');
    expect(url.searchParams.get('description')).toBe('Detalhe do problema\nsegunda linha');
    expect(url.searchParams.get('environment')).toMatch(/Page: http.*lang=pt[\s\S]*Locale: pt/);
    await expect(page.locator('#sc-bug-report-title')).toHaveValue('Botão & quebrado');
    await expect(page.locator('#sc-bug-report-issue-link')).toHaveAttribute('href', url.href);
  });

  test('clique duplo no envio abre uma só aba', async ({ page, context }) => {
    await stubGitHub(context);
    await page.goto('/?lang=en');
    await page.locator('#sc-bug-report-open').click();
    await page.locator('#sc-bug-report-title').fill('Twice');
    await page.locator('#sc-bug-report-submit').dblclick();
    await expect(page.locator('#sc-bug-report-issue-link')).toBeVisible();
    await page.waitForTimeout(500);
    expect(context.pages()).toHaveLength(2);
  });

  test('imagem é copiada para colar no GitHub', async ({ page, context }) => {
    await stubGitHub(context);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/?lang=en');
    await page.locator('#sc-bug-report-open').click();
    await page.locator('#sc-bug-report-title').fill('With image');
    await page.locator('#sc-bug-report-file').setInputFiles(fixturePng);
    await expect(page.locator('#sc-bug-report-preview-wrap')).toBeVisible();
    await expect(page.locator('#sc-bug-report-submit')).toBeEnabled();
    await page.locator('#sc-bug-report-submit').click();
    await expect(page.locator('#sc-bug-report-status')).toContainText('Image copied');
    await page.bringToFront();
    const types = await page.evaluate(async () =>
      (await navigator.clipboard.read()).flatMap((item) => [...item.types])
    );
    expect(types).toContain('image/png');
  });

  test('sem acesso à área de transferência, a imagem é baixada', async ({ page, context }) => {
    await stubGitHub(context);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined });
    });
    await page.goto('/?lang=en');
    await page.locator('#sc-bug-report-open').click();
    await page.locator('#sc-bug-report-title').fill('With image');
    await page.locator('#sc-bug-report-file').setInputFiles(fixturePng);
    await expect(page.locator('#sc-bug-report-preview-wrap')).toBeVisible();
    await expect(page.locator('#sc-bug-report-submit')).toBeEnabled();
    const download = page.waitForEvent('download');
    await page.locator('#sc-bug-report-submit').click();
    expect((await download).suggestedFilename()).toBe('sacred-chants-report.png');
    await expect(page.locator('#sc-bug-report-status')).toContainText('Image downloaded');
  });

  test('descrição longa é encurtada para caber no endereço, com aviso', async ({ page, context }) => {
    await stubGitHub(context);
    await page.goto('/?lang=hi#' + 'x'.repeat(8000));
    await page.locator('#sc-bug-report-open').click();
    const long = 'पाठ '.repeat(1500);
    await page.locator('#sc-bug-report-title').fill('Long');
    await page.locator('#sc-bug-report-description').fill(long);
    await page.locator('#sc-bug-report-submit').click();
    const href = await page.locator('#sc-bug-report-issue-link').getAttribute('href');
    expect(href!.length).toBeLessThanOrEqual(7500);
    expect(new URL(href!).searchParams.get('description')).toMatch(/\[…\]$/);
    await expect(page.locator('#sc-bug-report-status')).toContainText('पाठ बहुत लंबा था');
    await expect(page.locator('#sc-bug-report-description')).toHaveValue(long);
  });
});
