/**
 * A cost shared with a team member — Upwork Connects, say — is entered once,
 * in full, under Money already spent there; the member's part comes off their
 * pay and the company bears the rest.
 *
 *   npm run build && node scripts/e2e-shared.mjs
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
}).listen(5655);

let failures = 0;
const ok = (label, cond, detail = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};

// $400 at 280 = PKR 112,000; the team's 70% = PKR 78,400, all of it Ali's.
const seed = {
  version: 1, activePeriodId: 'oct',
  periods: [{
    id: 'oct', label: 'October 2026', usdToPkr: 280, timeFormat: 'decimal', visibility: 'core', ignoredProjects: [],
    reimbursements: [], otherPayables: [], withheld: [], localWages: [], transfers: [],
    accounts: [{ id: 'a1', name: 'Client', owner: '', currency: 'USD', rate: 10, entries: [40], feePct: 0, adjustmentUsd: 0,
      freelancerPct: 70, status: 'Received', receivedAmount: null, aliases: [], paidDirect: false, cycleStart: '', cycleEnd: '',
      bonusIds: [], notes: '' }],
    staff: [
      { id: 's1', name: 'Ali', shares: { a1: 1 }, adjustmentPkr: 0, retained: true, advancePkr: 0, notes: '' },
      { id: 's2', name: 'Sara', shares: {}, adjustmentPkr: 0, retained: false, advancePkr: 0, notes: '' },
    ],
  }],
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route('**/seed.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(seed) }));
await page.goto('http://localhost:5655', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);

const tab = async (name) => { await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(200); };
const type = async (locator, text) => {
  await locator.click(); await locator.press('Control+a'); await locator.pressSequentially(text, { delay: 25 }); await locator.blur();
  await page.waitForTimeout(150);
};
const leftToSend = async () => (await page.locator('.row.final dd').first().innerText()).trim();

await tab('Distributions');
ok('nothing spent yet: all PKR 112,000 less Ali’s pay is left to send', (await leftToSend()) === 'PKR 33,600', await leftToSend());

const panel = page.locator('section.panel').filter({ has: page.locator('h2', { hasText: 'Money already spent there' }) });
await panel.getByRole('button', { name: 'Add' }).click();
await page.waitForTimeout(150);
await type(panel.locator('td input.cell-input').first(), 'Upwork Connects');
await type(page.getByLabel('Upwork Connects, whole cost'), '15');
ok('the whole cost comes off what is left to send', (await leftToSend()) === 'PKR 29,400', await leftToSend());

await page.getByLabel('Who shares Upwork Connects').selectOption({ label: 'Ali' });
await type(page.getByLabel("Ali's part of Upwork Connects"), '6');
ok('the company’s part is shown', /company pays \$9\.00/.test(await panel.innerText()), await panel.innerText());
// Ali is paid here, so his part stays in the pot: 29,400 + 6 × 280 = 31,080.
ok('Ali’s part, taken off his pay, stays in what is left to send', (await leftToSend()) === 'PKR 31,080', await leftToSend());

await tab('Payrolls');
const ali = page.locator('tbody tr').filter({ has: page.locator('td.name input[value="Ali"]') });
ok('Ali’s pay is less his part: 78,400 − 1,680', /PKR 76,720/.test(await ali.innerText()), (await ali.innerText()).replace(/\s+/g, ' '));
ok('and says why', /after PKR 1,680 shared costs/.test(await ali.innerText()));

await tab('Distributions');
await type(page.getByLabel("Ali's part of Upwork Connects"), '20');
ok('a part bigger than the whole cost is flagged', /more than the whole cost, by \$5\.00/.test(await panel.innerText()));
await page.getByLabel('Who shares Upwork Connects').selectOption({ label: 'Nobody — the company pays it all' });
await page.waitForTimeout(150);
ok('back to nobody: the company pays it all again', (await leftToSend()) === 'PKR 29,400', await leftToSend());
ok('no page errors', errors.length === 0, errors.join('; '));

await browser.close();
srv.close();
console.log(failures ? `\n${failures} failed` : '\nA cost can be shared with a team member');
process.exit(failures ? 1 : 0);
