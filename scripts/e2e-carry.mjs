/**
 * Last month's left to send can be brought into this month, so money still
 * owed from it — or sent beyond it — is settled rather than lost.
 *
 *   npm run build && node scripts/e2e-carry.mjs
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
}).listen(5657);

let failures = 0;
const ok = (label, cond, detail = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};

// Each month: $400 at 280 = PKR 112,000 received; Ali (paid here) keeps his
// 78,400, so 33,600 is left to send. October sent 30,000 of it: 3,600 left.
const month = (id, label, sent) => ({
  id, label, usdToPkr: 280, timeFormat: 'decimal', visibility: 'core', ignoredProjects: [],
  reimbursements: [], otherPayables: [], withheld: [], localWages: [],
  transfers: sent ? [{ id: 't' + id, label: 'Transfer', date: '', amountPkr: sent }] : [],
  accounts: [{ id: 'a' + id, name: 'Client', owner: '', currency: 'USD', rate: 10, entries: [40], feePct: 0, adjustmentUsd: 0,
    freelancerPct: 70, status: 'Received', receivedAmount: null, aliases: [], paidDirect: false, cycleStart: '', cycleEnd: '',
    bonusIds: [], notes: '' }],
  staff: [{ id: 's' + id, name: 'Ali', shares: { ['a' + id]: 1 }, adjustmentPkr: 0, retained: true, advancePkr: 0, notes: '' }],
});
const seed = { version: 1, activePeriodId: 'nov', periods: [month('oct', 'October 2026', 30000), month('nov', 'November 2026', 0)] };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route('**/seed.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(seed) }));
await page.goto('http://localhost:5657', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
const tab = async (name) => { await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(200); };
const leftToSend = async () => (await page.locator('.row.final dd').first().innerText()).trim();

await page.locator('.period-list button.period', { hasText: 'November' }).click();
await tab('Distributions');
const box = page.getByLabel('Bring in what October 2026 left to send');
ok("October's left to send is offered", await box.isVisible() && /Left from October 2026[\s\S]*PKR 3,600/.test(await page.locator('.carry-row').innerText()),
  await page.locator('.carry-row').innerText());
ok('a month made before this does not bring it in by itself', !(await box.isChecked()) && (await leftToSend()) === 'PKR 33,600', await leftToSend());
await box.check();
await page.waitForTimeout(200);
ok('brought in, it is added to this month', (await leftToSend()) === 'PKR 37,200', await leftToSend());
ok('and says so', /\+PKR 3,600/.test(await page.locator('.carry-row').innerText()));

// Sending more in October than it had comes off November.
await page.locator('.period-list button.period', { hasText: 'October' }).click();
await tab('Distributions');
const sent = page.locator('section.panel').filter({ has: page.locator('h2', { hasText: /sent/i }) }).locator('input[type="number"]').first();
await sent.click(); await sent.press('Control+a'); await sent.pressSequentially('40000', { delay: 20 }); await sent.blur();
await page.waitForTimeout(200);
ok('October now overpaid by 6,400', (await leftToSend()) === 'PKR -6,400' || (await leftToSend()) === '−PKR 6,400' || /6,400/.test(await leftToSend()), await leftToSend());
await page.locator('.period-list button.period', { hasText: 'November' }).click();
await tab('Distributions');
ok('the overpayment comes off November', (await leftToSend()) === 'PKR 27,200', await leftToSend());

// A month started now brings its month before in by itself.
await page.getByRole('button', { name: 'Start a new month' }).click();
await page.waitForTimeout(300);
await tab('Distributions');
ok('a new month brings in what the last one left', await page.getByLabel('Bring in what November 2026 left to send').isChecked());
ok('no page errors', errors.length === 0, errors.join('; '));

await browser.close();
srv.close();
console.log(failures ? `\n${failures} failed` : "\nLast month's left to send can be brought in");
process.exit(failures ? 1 : 0);
