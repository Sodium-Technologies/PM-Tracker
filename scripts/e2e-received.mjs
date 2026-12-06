/**
 * The Received column: "full" fills in the whole estimate, "clear" empties a
 * client's box, and "clear all" in the column's heading empties every one.
 *
 *   npm run build && node scripts/e2e-received.mjs
 *
 * Runs against the built app in local mode with a made-up month.
 */
import { chromium } from 'playwright';
import { createServer } from 'http';
import { readFileSync, existsSync } from 'fs';
import { extname, join } from 'path';

const root = new URL('../dist', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = createServer((req, res) => {
  const path = req.url.split('?')[0];
  const p = join(root, path === '/' ? 'index.html' : path);
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(5658);

let failures = 0;
const ok = (label, cond, detail = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};

// $400 a client. "Imported" is marked received by an imported sheet's status.
const acct = (id, name, status) => ({ id, name, owner: '', currency: 'USD', rate: 10, entries: [40], feePct: 0, adjustmentUsd: 0,
  freelancerPct: 70, status, receivedAmount: null, aliases: [], paidDirect: false, cycleStart: '', cycleEnd: '', bonusIds: [], notes: '' });
const seed = { version: 1, activePeriodId: 'nov', periods: [{
  id: 'nov', label: 'November 2026', usdToPkr: 280, timeFormat: 'decimal', visibility: 'core', ignoredProjects: [],
  reimbursements: [], otherPayables: [], withheld: [], localWages: [], transfers: [],
  accounts: [acct('a1', 'Typed', 'Pending'), acct('a2', 'Imported', 'Received')], staff: [] }] };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await (await browser.newContext({ viewport: { width: 1900, height: 700 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
await page.route('**/seed.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(seed) }));
await page.goto('http://localhost:5658', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.getByRole('button', { name: 'Revenue', exact: true }).click();
await page.waitForTimeout(200);
const box = (name) => page.getByRole('spinbutton', { name: `Received from ${name}`, exact: true });
const footerReceived = async () => (await page.locator('tfoot td.fig.mono.total').nth(1).innerText()).trim();

ok('nothing typed: the box is empty', (await box('Typed').inputValue()) === '');
await page.getByLabel('Typed received in full').click();
await page.waitForTimeout(150);
ok('"full" fills in the whole estimate', (await box('Typed').inputValue()) === '400', await box('Typed').inputValue());
ok('and "full" goes away once it is full', (await page.getByLabel('Typed received in full').count()) === 0);
await box('Typed').click(); await box('Typed').press('Control+a'); await box('Typed').pressSequentially('250', { delay: 20 }); await box('Typed').blur();
await page.waitForTimeout(150);
ok('a part payment brings "full" back', (await page.getByLabel('Typed received in full').count()) === 1);
await page.getByLabel('Clear what was received from Typed').click();
await page.waitForTimeout(150);
ok('"clear" empties the box', (await box('Typed').inputValue()) === '');
ok('and nothing counts as received from it', (await footerReceived()) === '$400.00', await footerReceived());

await page.getByLabel('Clear what was received from Imported').click();
await page.waitForTimeout(150);
ok('"clear" also empties a client an imported sheet marked received', (await footerReceived()) === '$0.00', await footerReceived());

for (const n of ['Typed', 'Imported']) { await page.getByLabel(`${n} received in full`).click(); await page.waitForTimeout(100); }
ok('both in full', (await footerReceived()) === '$800.00', await footerReceived());
await page.locator('thead th').filter({ hasText: 'Received' }).getByRole('button', { name: 'clear all' }).click();
await page.waitForTimeout(200);
ok('"clear all" in the heading empties every box',
  (await box('Typed').inputValue()) === '' && (await box('Imported').inputValue()) === '' && (await footerReceived()) === '$0.00', await footerReceived());
ok('and goes away when there is nothing to clear', (await page.locator('thead').getByRole('button', { name: 'clear all' }).count()) === 0);
ok('no page errors', errors.length === 0, errors.join('; '));

await browser.close();
srv.close();
console.log(failures ? `\n${failures} failed` : '\nThe Received column fills in full and clears');
process.exit(failures ? 1 : 0);
