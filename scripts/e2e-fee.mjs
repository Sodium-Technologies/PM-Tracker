/**
 * A client's fee can be a percentage or a flat amount, switched with the tag
 * beside it on the Revenue tab.
 *
 *   npm run build && node scripts/e2e-fee.mjs
 *
 * Runs against the built app in local mode with a made-up month.
 */
import { chromium } from 'playwright';
import * as XLSX from 'xlsx';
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
}).listen(5654);

let failures = 0;
const ok = (label, cond, detail = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};

const account = (id, name, entries, feePct) => ({ bonus: 0,
  id, name, owner: '', currency: 'USD', rate: 10, entries, feePct, adjustmentUsd: 0, freelancerPct: 70,
  status: 'Pending', receivedAmount: null, aliases: [], paidDirect: false, cycleStart: '', cycleEnd: '',
  bonusIds: [], notes: '',
});
// Saved before flat fees existed: no feeKind, no feeFlat.
const seed = {
  version: 1, activePeriodId: 'oct',
  periods: [{
    id: 'oct', label: 'October 2026', usdToPkr: 280, timeFormat: 'decimal', visibility: 'core', ignoredProjects: [],
    reimbursements: [], otherPayables: [], withheld: [], localWages: [], transfers: [],
    accounts: [account('a1', 'Luxe', [20, 20], 10), account('a2', 'Quiet', [0], 0)],
    staff: [{ id: 's1', name: 'Ali', shares: { a1: 1, a2: 1 }, adjustmentPkr: 0, retained: false, advancePkr: 0, notes: '' }],
  }],
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route('**/seed.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(seed) }));
await page.goto('http://localhost:5654', { waitUntil: 'networkidle' });
await page.waitForTimeout(600);

const revenue = async () => {
  await page.getByRole('button', { name: 'Revenue', exact: true }).click();
  await page.waitForTimeout(150);
};
const row = (name) => page.locator('tbody tr').filter({ has: page.locator(`td.name input[value="${name}"]`) });
const estimated = async (name) => (await row(name).locator('td.fig.mono.total').innerText()).trim();
const feeTag = (name) => row(name).locator('td.fig button.tag.toggle').nth(1);
const footerFee = async () => (await page.locator('tfoot td.fig.mono').nth(2).innerText()).trim();
const footerBeforeFee = async () => (await page.locator('tfoot td.fig.mono').nth(1).innerText()).trim();
const beforeFee = async (name) => (await row(name).locator('td.fig.mono').nth(1).innerText()).trim();
const type = async (locator, text) => {
  await locator.click();
  await locator.press('Control+a');
  await locator.pressSequentially(text, { delay: 30 });
  await locator.blur();
  await page.waitForTimeout(150);
};

await revenue();
ok('an account saved before flat fees still shows its percentage', (await feeTag('Luxe').innerText()) === '%');
ok('and works out as before: $400 less 10%', (await estimated('Luxe')) === '$360.00', await estimated('Luxe'));

await feeTag('Luxe').click();
await page.waitForTimeout(150);
ok('clicking the % tag makes it a flat fee in the account currency', (await feeTag('Luxe').innerText()) === 'USD');
ok('a flat fee box replaces the percentage box', await page.getByLabel('Flat fee for Luxe').isVisible());
ok('with no flat fee typed yet, nothing comes off', (await estimated('Luxe')) === '$400.00', await estimated('Luxe'));

await type(page.getByLabel('Flat fee for Luxe'), '50');
ok('a flat $50 comes off the $400', (await estimated('Luxe')) === '$350.00', await estimated('Luxe'));
ok('the fee total counts it', (await footerFee()) === '$50.00', await footerFee());

await feeTag('Luxe').click();
await page.waitForTimeout(150);
ok('switching back keeps the percentage that was there', (await page.getByLabel('Fee for Luxe, percent').inputValue()) === '10');
ok('and the percentage applies again', (await estimated('Luxe')) === '$360.00', await estimated('Luxe'));
await feeTag('Luxe').click();
await page.waitForTimeout(150);
ok('and switching to flat again keeps the $50', (await page.getByLabel('Flat fee for Luxe').inputValue()) === '50');

await feeTag('Quiet').click();
await type(page.getByLabel('Flat fee for Quiet'), '25');
ok('a month with nothing billed owes no flat fee', (await estimated('Quiet')) === '$0.00', await estimated('Quiet'));
ok('and the row says so', /not charged/.test(await row('Quiet').innerText())
  && /Nothing is billed/.test(await row('Quiet').locator('span.sub[title]').getAttribute('title')));

// A client bonus: a 10% fee takes its share, a flat fee does not.
await type(page.getByLabel('Bonus from Luxe'), '100');
ok('a bonus under a flat fee adds in full', (await estimated('Luxe')) === '$450.00', await estimated('Luxe'));
ok('before fee includes the bonus', (await beforeFee('Luxe')) === '$500.00', await beforeFee('Luxe'));
ok('and so does the before-fee total', (await footerBeforeFee()) === '$500.00', await footerBeforeFee());
const parts = await row('Luxe').locator('.bonus-part').allInnerTexts();
ok('in PKR shows the bonus inside it: $100 = PKR 28,000', parts[0] === 'incl. bonus PKR 28,000', parts.join(' / '));
ok('and so does the team share: 70% of it', parts[1] === 'incl. bonus PKR 19,600', parts.join(' / '));
await feeTag('Luxe').click();
await page.waitForTimeout(150);
ok('under a 10% fee it adds $90', (await estimated('Luxe')) === '$450.00', await estimated('Luxe'));
ok('and the fee total counts the fee on the bonus', (await footerFee()) === '$50.00', await footerFee());
await feeTag('Luxe').click();
await page.waitForTimeout(150);
await type(page.getByLabel('Bonus from Luxe'), '0');

// The Excel download says which kind of fee each account has.
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download as Excel' }).click()]);
const wb = XLSX.read(readFileSync(await dl.path()));
const sheet = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames.find((n) => n !== 'Summary')], { header: 1 });
const head = sheet[0];
const luxe = sheet.find((r) => r[0] === 'Luxe');
ok('the download marks a flat fee as flat', luxe?.[head.indexOf('Fee %')] === '50 USD flat', String(luxe?.[head.indexOf('Fee %')]));
ok('with the fee itself beside it', luxe?.[head.indexOf('Fee')] === 50, String(luxe?.[head.indexOf('Fee')]));
ok('and Earned USD where it always was', head[9] === 'Earned USD' && luxe?.[9] === 350, `${head[9]} ${luxe?.[9]}`);

// Kept across a reload, and into the next month.
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(400);
await revenue();
ok('a flat fee survives a reload', (await feeTag('Luxe').innerText()) === 'USD' && (await estimated('Luxe')) === '$350.00',
  `${await feeTag('Luxe').innerText()} ${await estimated('Luxe')}`);
await page.getByRole('button', { name: 'Start a new month' }).click();
await page.waitForTimeout(300);
await revenue();
ok('a new month keeps the flat fee', (await feeTag('Luxe').innerText()) === 'USD'
  && (await page.getByLabel('Flat fee for Luxe').inputValue()) === '50');
ok('but owes it only once there is something billed', (await estimated('Luxe')) === '$0.00', await estimated('Luxe'));
// A bonus shows on the dashboard and in the month's summary.
await type(page.getByLabel('Flat fee for Luxe'), '0');
await type(page.getByLabel('Bonus from Luxe'), '100');
const estimatedNov = await estimated('Luxe');
await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
await page.waitForTimeout(300);
const tile = (label) => page.locator('.figures .figure').filter({ has: page.locator('dt', { hasText: label }) });
ok('the dashboard totals client bonuses', (await tile('Client bonuses').locator('dd').innerText()) === '$100.00',
  await tile('Client bonuses').innerText());
ok('and says how much was this month', /\$100\.00 in November 2026/.test(await tile('Client bonuses').innerText()));
ok('earned so far includes them: October $350 + November $100',
  (await tile('Earned so far').locator('dd').innerText()) === '$450.00' && /bonuses included/.test(await tile('Earned so far').innerText()),
  `${await tile('Earned so far').innerText()} (November ${estimatedNov})`);
await page.locator('.period-list button.period', { hasText: 'November' }).click();
await page.getByRole('button', { name: 'Summary', exact: true }).click();
await page.waitForTimeout(200);
ok("the month's summary shows the bonus", /of which client bonuses[\s\S]*\$100\.00/.test(await page.locator('dl.settle').first().innerText()));
ok('no page errors', errors.length === 0, errors.join('; '));

await browser.close();
srv.close();
console.log(failures ? `\n${failures} failed` : '\nA fee can be a percentage or a flat amount');
process.exit(failures ? 1 : 0);
