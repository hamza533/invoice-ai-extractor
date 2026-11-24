// Captures portfolio screenshots and video textures from the running app.
// Runs inside mcr.microsoft.com/playwright:v1.65.1-noble on the compose network:
//   BASE=http://ui:3000  ADMIN_EMAIL=...  ADMIN_PW=...  node capture.mjs
// Outputs (relative to /out):
//   screenshots/*.png            portfolio stills (1920x1080 @2x, phone @3x)
//   textures/*.png               full-page 2x textures + element crops (4x hires)
//   layout.json                  element boxes in page CSS px per texture
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE ?? 'http://ui:3000';
const OUT = process.env.OUT ?? '/out';
const EMAIL = process.env.ADMIN_EMAIL;
const PW = process.env.ADMIN_PW;
if (!EMAIL || !PW) throw new Error('ADMIN_EMAIL / ADMIN_PW missing');

const SHOTS = path.join(OUT, 'screenshots');
const TEX = path.join(OUT, 'textures');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TEX, { recursive: true });
const layout = {};

const settle = async (page, ms = 700) => {
  // Park the pointer on empty sidebar space so no row shows a hover state.
  await page.mouse.move(8, (page.viewportSize()?.height ?? 1080) - 8);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(ms);
};

// Page-space boxes (CSS px from the top-left of the full page).
const boxesOf = (page, selector) =>
  page.$$eval(selector, (els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.left + window.scrollX),
        y: Math.round(r.top + window.scrollY),
        w: Math.round(r.width),
        h: Math.round(r.height),
        text: (el.getAttribute('data-bbox') || el.getAttribute('data-testid') || '').slice(0, 60),
      };
    }),
  );
const boxOf = async (page, selector) => (await boxesOf(page, selector))[0] ?? null;

const pageHeight = (page) => page.evaluate(() => document.documentElement.scrollHeight);

const login = async (page) => {
  await page.goto(`${BASE}/login`);
  await page.getByTestId('login-email').fill(EMAIL);
  await page.getByTestId('login-password').fill(PW);
  await page.getByTestId('login-submit').click();
  await page.waitForURL(`${BASE}/`);
  await page.getByTestId('document-row').first().waitFor();
};

const docId = async (page, filename) => {
  const res = await page.request.get(`${BASE}/api/documents?page_size=50&q=${encodeURIComponent(filename)}`);
  const json = await res.json();
  const doc = json.items.find((d) => d.filename === filename);
  if (!doc) throw new Error(`no document ${filename}`);
  return doc.id;
};

const openReview = async (page, id) => {
  await page.goto(`${BASE}/documents/${id}`);
  await page.getByTestId('page-canvas').waitFor();
  await page.waitForFunction(() => {
    const img = document.querySelector('[data-testid="page-canvas"] img');
    return img && img.complete && img.naturalWidth > 0;
  });
  await page.getByRole('button', { name: /fit width/i }).click().catch(() => {});
  await settle(page, 900);
};

const browser = await chromium.launch();

// ---------- logged out: login page ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.getByTestId('login-email').waitFor();
  await settle(page);
  await page.screenshot({ path: path.join(SHOTS, '01-sign-in.png') });
  await ctx.close();
}

// ---------- desktop 2x ----------
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await login(page);
await settle(page, 1200);

// Documents list
await page.screenshot({ path: path.join(SHOTS, '02-documents.png') });
await page.screenshot({ path: path.join(TEX, 'documents-full.png'), fullPage: true });
layout.documents = {
  pageH: await pageHeight(page),
  rows: await boxesOf(page, '[data-testid="document-row"]'),
  table: await boxOf(page, '[data-testid="documents-table"]'),
  stats: await boxOf(page, '[data-testid="stats"]'),
  tabs: await boxOf(page, '[data-testid="tab-all"]'),
};

// Upload page
await page.goto(`${BASE}/upload`);
await page.getByTestId('dropzone').waitFor();
await settle(page);
await page.screenshot({ path: path.join(SHOTS, '03-upload.png') });

// Review: Northwind (flagged vendor name)
const northwind = await docId(page, 'northwind-office-supplies.pdf');
await openReview(page, northwind);
await page.screenshot({ path: path.join(SHOTS, '04-review-flagged-field.png') });
await page.screenshot({ path: path.join(TEX, 'review-northwind.png'), fullPage: true });
layout.reviewNorthwind = {
  pageH: await pageHeight(page),
  canvas: await boxOf(page, '[data-testid="page-canvas"]'),
  bboxes: await boxesOf(page, '[data-bbox]'),
  vendorField: await boxOf(page, '[data-testid="field-vendor_name"]'),
  invoiceField: await boxOf(page, '[data-testid="field-invoice_number"]'),
  approve: await boxOf(page, '[data-testid="approve-button"]'),
};
// Same page with the extraction boxes hidden: the "before the scan" state.
await page.addStyleTag({ content: '[data-bbox]{visibility:hidden !important}' });
await settle(page, 300);
await page.screenshot({ path: path.join(TEX, 'review-northwind-raw.png'), fullPage: true });

// Review: Acme (line items != subtotal error)
const acme = await docId(page, 'acme-logistics-freight.pdf');
await openReview(page, acme);
await page.screenshot({ path: path.join(SHOTS, '05-review-rule-error.png') });
await page.screenshot({ path: path.join(TEX, 'review-acme.png'), fullPage: true });
layout.reviewAcme = {
  pageH: await pageHeight(page),
  diagnostics: await boxOf(page, '[data-testid="diagnostics"]'),
  issues: await boxesOf(page, '[data-testid="issue-card"]'),
  lineItems: await boxOf(page, '[data-testid="line-items"]'),
};

// Exports
await page.goto(`${BASE}/exports`);
await page.getByTestId('export-row').first().waitFor();
await settle(page);
await page.screenshot({ path: path.join(SHOTS, '06-exports.png') });
await page.screenshot({ path: path.join(TEX, 'exports-full.png'), fullPage: true });
layout.exports = {
  pageH: await pageHeight(page),
  rows: await boxesOf(page, '[data-testid="export-row"]'),
  table: await boxOf(page, '[data-testid="exports-table"]'),
  csv: await boxOf(page, '[data-testid="csv-invoices"]'),
  sheets: await boxOf(page, '[data-testid="export-sheets"]'),
  webhook: await boxOf(page, '[data-testid="export-webhook"]'),
};

// Settings
await page.goto(`${BASE}/settings`);
await page.getByTestId('threshold-value').waitFor();
await settle(page);
await page.screenshot({ path: path.join(SHOTS, '07-settings.png') });
await ctx.close();

// ---------- hi-res element crops (4x) for push-in shots ----------
{
  const hctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 4 });
  const hp = await hctx.newPage();
  await login(hp);
  await openReview(hp, northwind);
  await hp.getByTestId('field-vendor_name').screenshot({ path: path.join(TEX, 'vendor-field-4x.png') });
  await openReview(hp, acme);
  await hp.getByTestId('issue-card').first().screenshot({ path: path.join(TEX, 'issue-card-4x.png') });
  await hctx.close();
}

// ---------- phone ----------
{
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  const mp = await mctx.newPage();
  await login(mp);
  await settle(mp, 1000);
  await mp.screenshot({ path: path.join(SHOTS, '08-phone-documents.png') });
  await mp.goto(`${BASE}/documents/${northwind}`);
  await mp.getByTestId('page-canvas').waitFor();
  await mp.getByRole('button', { name: /fit width/i }).click().catch(() => {});
  await settle(mp, 1200);
  await mp.screenshot({ path: path.join(SHOTS, '09-phone-review.png') });
  await mctx.close();
}

fs.writeFileSync(path.join(OUT, 'layout.json'), JSON.stringify(layout, null, 2));
await browser.close();
console.log('captured', Object.keys(layout).join(', '));
