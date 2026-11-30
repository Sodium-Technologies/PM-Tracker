/**
 * Typing into a shared month must stick.
 *
 *   VITE_SUPABASE_URL=https://stub.supabase.co VITE_SUPABASE_ANON_KEY=stub-key npm run build
 *   node scripts/e2e-typing.mjs
 *
 * Every save to a shared month comes back to the page that made it, as a live
 * change on the periods table. The page then reads the months again. If that
 * read lands while somebody is still typing, it must not put back what the
 * database held a moment ago: that is the "it undoes what I wrote" bug.
 *
 * Supabase is stubbed at the network boundary, including its realtime socket,
 * with the delays a real project has, so the save, the echo and the re-read
 * overlap the typing the way they do in use.
 */
import { chromium } from 'playwright';
import { createServer } from 'http';
import { readFileSync, existsSync } from 'fs';
import { extname, join } from 'path';

const root = new URL('../dist', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = createServer((req, res) => {
  const path = req.url.split('?')[0];
  const p = join(root, path === '/' ? 'index.html' : path);
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(5612);

const ORIGIN = 'http://localhost:5612';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

let failures = 0;
const ok = (label, cond, detail = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const EMAIL = 'admin@example.com';
const jwt = (email) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600,
  })}.stub-signature`;
};
const session = (email) => ({
  access_token: jwt(email), token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'stub-refresh-token',
  user: { id: 'stub-user', email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
});

const month = (id, label, name) => ({
  id, label, usdToPkr: 280, timeFormat: 'decimal', visibility: 'core',
  accounts: [{
    id: `${id}-a`, name, owner: '', currency: 'USD', rate: 10, entries: [20],
    feePct: 0, adjustmentUsd: 0, freelancerPct: 70, status: 'Pending', receivedAmount: null, notes: '',
  }],
  staff: [{ id: `${id}-s`, name: 'Member', shares: { [`${id}-a`]: 1 }, adjustmentPkr: 0, retained: false, notes: '' }],
  reimbursements: [], otherPayables: [], withheld: [], localWages: [], transfers: [],
});

/** Open the app against a stubbed project. `server` is the database: what it
 *  holds, and what each call costs in time. */
async function open() {
  const server = {
    periods: new Map([
      ['p1', month('p1', 'September 2026', 'Alpha')],
      ['p2', month('p2', 'October 2026', 'Beta')],
    ]),
    writes: [],
    reads: 0,
    writeMs: 250, readMs: 150, echoMs: 40,
  };
  const ctx = await browser.newContext();
  const sockets = new Set();

  /** A live change, as the realtime server sends one, to every page listening. */
  const echo = (id) => {
    for (const { ws, topic, ids } of sockets) {
      ws.send(JSON.stringify([null, null, topic, 'postgres_changes', {
        ids,
        data: {
          type: 'UPDATE', schema: 'public', table: 'periods', commit_timestamp: new Date().toISOString(),
          record: { id }, old_record: { id }, columns: [], errors: null,
        },
      }]));
    }
  };

  await ctx.routeWebSocket(/stub\.supabase\.co\/realtime/, (ws) => {
    ws.onMessage((raw) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(raw));
      if (event === 'phx_join') {
        const changes = (payload?.config?.postgres_changes ?? []).map((f, i) => ({ id: 900 + i, ...f }));
        ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { postgres_changes: changes } }]));
        if (changes.length) sockets.add({ ws, topic, ids: changes.map((c) => c.id) });
        return;
      }
      if (ref) ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
    });
  });

  await ctx.route('**/stub.supabase.co/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/auth/v1/token')) return json(session(EMAIL));
    if (url.includes('/auth/v1/user')) return json(session(EMAIL).user);
    if (url.includes('/rest/v1/app_users')) return json([{ email: EMAIL, role: 'super_admin', staff_name: null }]);
    if (url.includes('/rest/v1/team_pay')) return json([]);
    if (url.includes('/rest/v1/pm_loans')) return json([]);
    if (url.includes('/rest/v1/periods')) {
      if (req.method() === 'GET') {
        server.reads++;
        // The database answers with what it held when it was asked.
        const rows = [...server.periods.values()].map((p) => ({
          id: p.id, label: p.label, data: JSON.parse(JSON.stringify(p)), visibility: p.visibility, owner_email: EMAIL,
        }));
        await sleep(server.readMs);
        return json(rows);
      }
      const rows = JSON.parse(req.postData() || '[]');
      await sleep(server.writeMs);
      for (const r of rows) {
        server.periods.set(r.id, r.data);
        server.writes.push(r.data);
        setTimeout(() => echo(r.id), server.echoMs);
      }
      return json([]);
    }
    return json({});
  });

  await ctx.addInitScript((s) => {
    window.localStorage.setItem('sb-stub-auth-token', JSON.stringify(s));
  }, session(EMAIL));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(ORIGIN, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  return { page, ctx, server, errors, echo };
}

const openMonth = async (page, name) => {
  await page.locator('.period-list button.period', { hasText: name }).click();
  await page.getByRole('button', { name: 'Revenue', exact: true }).click();
  await page.waitForTimeout(100);
};
const nameBox = (page) => page.locator('td.name input.cell-input').first();
const settle = (page) => page.waitForTimeout(2500);
const stored = (server, id) => server.periods.get(id).accounts[0];

// 1. Typing with a pause long enough for a save, then carrying on
{
  const { page, ctx, server, errors } = await open();
  await openMonth(page, 'September');
  const box = nameBox(page);
  await box.click();
  await box.press('Control+a');
  await box.pressSequentially('Hel', { delay: 60 });
  await page.waitForTimeout(800); // longer than the save delay: this part goes off
  await box.pressSequentially('lo there', { delay: 60 }); // typed while it comes back
  await settle(page);
  ok('a name typed across a save stays as typed', (await box.inputValue()) === 'Hello there', await box.inputValue());
  ok('the database ends up with the name as typed', stored(server, 'p1').name === 'Hello there', stored(server, 'p1').name);
  ok('the save came back and was read again (the race was exercised)', server.reads >= 2, `${server.reads} reads`);

  // A number, the same way.
  const rate = page.locator('td.fig input[type="number"]').first();
  await rate.click();
  await rate.press('Control+a');
  await rate.pressSequentially('12', { delay: 60 });
  await page.waitForTimeout(800);
  await rate.pressSequentially('34', { delay: 60 });
  await settle(page);
  ok('a number typed across a save stays as typed', (await rate.inputValue()) === '1234', await rate.inputValue());
  ok('the database ends up with the number as typed', stored(server, 'p1').rate === 1234, String(stored(server, 'p1').rate));

  // The time entries, the same way.
  const entries = page.locator('input.entries').first();
  await entries.click();
  await entries.press('Control+a');
  await entries.pressSequentially('10 + 1', { delay: 60 });
  await page.waitForTimeout(800);
  await entries.pressSequentially('0 + 5', { delay: 60 });
  await settle(page);
  ok('time entries typed across a save stay as typed', (await entries.inputValue()) === '10 + 10 + 5', await entries.inputValue());
  ok('the database ends up with the entries as typed',
    JSON.stringify(stored(server, 'p1').entries) === '[10,10,5]', JSON.stringify(stored(server, 'p1').entries));

  // Steady typing with short pauses, the way people actually type.
  const box2 = nameBox(page);
  await box2.click();
  await box2.press('Control+a');
  const words = ['Post', ' Road', ' Management', ' LLC'];
  for (const w of words) {
    await box2.pressSequentially(w, { delay: 45 });
    await page.waitForTimeout(650);
  }
  await settle(page);
  ok('a longer name typed in bursts stays as typed', (await box2.inputValue()) === 'Post Road Management LLC', await box2.inputValue());
  ok('the database ends up with the longer name', stored(server, 'p1').name === 'Post Road Management LLC', stored(server, 'p1').name);
  ok('no page errors while typing', errors.length === 0, errors.join('; '));
  await ctx.close();
}

// 2. Someone else's change still arrives when nobody here is typing
{
  const { page, ctx, server, echo, errors } = await open();
  await openMonth(page, 'September');
  const p1 = server.periods.get('p1');
  p1.accounts[0].name = 'Changed elsewhere';
  echo('p1');
  await page.waitForTimeout(1000);
  ok("another editor's change shows up", (await nameBox(page).inputValue()) === 'Changed elsewhere', await nameBox(page).inputValue());
  ok('no page errors for a live change', errors.length === 0, errors.join('; '));
  await ctx.close();
}

// 3. An edit in one month is saved even when the next edit is in another month
{
  const { page, ctx, server, errors } = await open();
  await openMonth(page, 'October');
  await nameBox(page).click();
  await nameBox(page).press('Control+a');
  await nameBox(page).pressSequentially('October name', { delay: 30 });
  // Straight to another month, inside the save delay.
  await openMonth(page, 'September');
  await nameBox(page).click();
  await nameBox(page).press('Control+a');
  await nameBox(page).pressSequentially('September name', { delay: 30 });
  await settle(page);
  ok('the first month\'s edit is saved', stored(server, 'p2').name === 'October name', stored(server, 'p2').name);
  ok('the second month\'s edit is saved', stored(server, 'p1').name === 'September name', stored(server, 'p1').name);
  await openMonth(page, 'October');
  ok('the first month still shows its edit', (await nameBox(page).inputValue()) === 'October name', await nameBox(page).inputValue());
  ok('no page errors moving between months', errors.length === 0, errors.join('; '));
  await ctx.close();
}

// 4. Scrolling over a number box must not change the number in it
{
  const { page, ctx, server } = await open();
  await openMonth(page, 'September');
  const rate = page.locator('td.fig input[type="number"]').first();
  await rate.click();
  const before = await rate.inputValue();
  await rate.hover();
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(1200);
  ok('scrolling over a number box leaves it alone', (await rate.inputValue()) === before, `${before} → ${await rate.inputValue()}`);
  ok('scrolling saves nothing', server.writes.length === 0, `${server.writes.length} writes`);
  await ctx.close();
}

await browser.close();
srv.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
