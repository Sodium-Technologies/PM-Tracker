# CKO PM Payroll

A dynamic payroll app for the property-management freelance book — replaces the
`PM_Mastersheet.xlsx` monthly tabs with a live calculator.

Nothing is hard-coded: accounts, team members, rates, platform fees, the
freelancer/company split and every division share are data you edit in the app,
per period.

## What it does

1. **Revenue** — one row per client account. Enter the rate and the individual
   time entries (`20 + 20 + 20 + 20`, just like the sheet). The app computes
   gross, the fee deduction, one-off adjustments, earned, the PKR conversion,
   and the team/company split. An account can be billed in USD or settled
   directly in PKR (click the currency tag on the rate), and a fixed line is
   simply a rate with a single unit. The fee is a percentage of the amount
   before fee, or a flat amount for the month in the account's currency (click
   the `%` tag beside it to switch); a month that bills nothing owes no flat
   fee. A client's bonus goes in the **Bonus** column, which counts in **Before fee**,
   as the client paid it: a
   percentage fee takes its share of it, a flat fee is not charged again, and
   the rest is split like the account. A new month starts with no bonus.
2. **Division** — a staff × account matrix of percentage shares of each
   account's freelancer pool. Columns that don't add to 100% are flagged, with
   the unassigned amount shown in PKR.
3. **Payouts & settlement** — per-person payout register (PKR and USD with the
   per-account breakdown and manual corrections), **wages paid here**,
   reimbursements, payables outside the matrix, amounts held back, transfers
   already made, and what still has to be remitted.
   A cost shared with a team member — Upwork Connects, where the split is
   worked out elsewhere — is entered once, in full, under **Money already spent
   there**; choose who shares it and type their part, which comes off their pay.
   The company bears the rest.
   **Left from last month** — on the Distributions tab, tick "Left from …" to
   bring the month before's left to send into this one: money it still owed
   (a client who paid late) is added, money sent beyond it comes off. Months
   started from now on bring it in by themselves.

### Adding weeks off Upwork

**Revenue → Add a week → Choose a CSV.** Hand it the transaction report straight
from Upwork (Reports → Transaction history → Download) and it does the rest.

Each week of work arrives in that file as two lines sharing a transaction id: an
Hourly line carrying `40.00 hours x $6.00 = $240.00`, and a Service Fee line
carrying `$240.00 x 10.0% = $24.00`. They are paired, so hours, rate and fee all
come from what Upwork actually charged rather than from anybody's arithmetic.
Withdrawals and withdrawal fees are money leaving the account, not money earned:
they are counted and reported at the bottom, never folded into hours.

Then two screens, in order:

1. **Which weeks belong to this month.** Every work week in the report, with the
   date it was paid and its totals. A report downloaded on the 30th holds work
   from late in the previous month and stops short of the week still in review,
   so this is where the month's boundary gets decided — by payment date or by
   work period, whichever the books use. Tick the weeks and the footer totals
   what was chosen.
2. **Which client each one belongs to.** Names are matched by one the person has
   already mapped by hand, then exactly, then by one containing the other
   ("Post Road Management LLC" against "Post Road Management"). Two candidates is
   not a match: the choice comes back, because a week on the wrong client's bill
   is not something the books report afterwards. An unmatched line defaults to
   **Leave it out** rather than to inventing a client.

**A mapping is remembered.** Point "BSF" at Doug once and the client keeps that
as an alias, honoured in every month from then on and marked *remembered* in the
review — so the weekly job is: choose the file, tick the weeks, apply.

**So is a dismissal.** A project on the report that is none of this ledger's
business — somebody else's contract, a personal one — can be set to **Never
import this project**. It is then left out of the week totals on every later
report, comes back already dismissed rather than asking again, and is marked
*not our business* in the review. Pointing it at a client again undoes that:
placing and dismissing are the same decision read in opposite directions.

Each line then chooses **Add to the month** or **Replace the month** for itself,
and the last column shows the hours that client will have once applied — so
applying the same weeks twice is visible before it happens rather than after.
The rate and fee percentage are taken from the report, and also check the
timesheet: a line whose money implies different hours than claimed is flagged in
the row with both figures.

A week only ever touches the month it is applied to. The panel names that month
in its heading and on its apply button, and `scripts/e2e-week.mjs` proves it
against the built app: it loads a report, applies it, then checks that exactly
one month in the rail moved and that it was the right one.

Typing a week in by hand — name, hours, earnings, fee — is still there, behind a
disclosure, for anything the report does not cover.

### Estimated and realised revenue

The Revenue tab carries three figures per client:

- **Estimated** — rate × time worked, less the fee. What the work is worth,
  whether or not anyone has paid for it.
- **Received** — what the client has actually sent. Realised revenue.
- **Outstanding** — the difference, shown only when there is one.

Received is left blank in the ordinary case and follows the status: the whole
estimate once the client is marked received, nothing before that. So a month
where everyone has paid shows received equal to estimated without anything being
typed.

Type a figure into Received when that is not true — a part payment, a short
payment, or money in before the month is closed. The row then shows an **auto**
link to hand it back to the status. A client marked received whose entered
amount falls short of the estimate raises a warning on the month, naming what is
still out.

Blank and zero are different answers: blank means "work it out from the status",
zero means "nothing has come in, and I mean it".

Only realised revenue counts towards what is left to send — see below.

### Who can see a month

Each month carries a **Seen by** setting, in the bar beside Duplicate and Delete:

| | Who opens it |
|---|---|
| **Only me** | the address that created the month, and nobody else — not another administrator either. Only an administrator may set this; an editor keeps the books but does not get to put a month out of the administrator's sight, and is not offered the option |
| **Core** | administrators and editors *(the default)* |
| **Everyone with access** | anyone on the access list, viewers included |

A month set to *Only me* shows a dot beside it in the rail, so you can tell at a
glance which of them are hidden.

**This is enforced in the database, not in the page.** Row-level security decides
which rows are returned at all, so a hidden month is not sent to anyone else's
browser — there is nothing for them to find in the page, the network traffic or
the export. The `owner_email` behind *Only me* is stamped by a trigger from the
signed-in address on insert and never changes afterwards, so a month cannot be
claimed by writing someone else's address into it.

Two consequences worth knowing:

- Whoever creates a month owns it — until an administrator sets it to **Only
  me**, which makes that administrator its owner. That is what "me" has to
  mean: otherwise an administrator could see a month, hide it, and be refused
  because the row still named somebody else. It cannot be used to take a month
  another administrator has already hidden, because a hidden month cannot be
  seen, and what cannot be seen cannot be changed. Sharing a hidden month again
  leaves its owner as it was.
- A month nobody may see is a month nobody may change: an editor cannot write
  over a private month it cannot read, nor delete it.

Visibility is written twice — the column the policies read, and a copy inside
the month itself — and the database takes **the narrower of the two**. A write
that reaches one and not the other therefore cannot be the one that opens a
month up. The page says so too: hiding a month on a project whose schema is out
of date reports that the setting has not reached the database, rather than
looking like it worked.

Re-run `supabase/schema.sql` after updating — it adds the two columns and the
policies, and claims every existing month for the first administrator, so none
of them become unreachable the first time one is marked private.

If saving then reports *"Could not find the 'visibility' column of 'periods' in
the schema cache"*, the column exists but Supabase's API layer has not noticed
it. Run `notify pgrst, 'reload schema';` and reload. The app does not depend on
it either way: a write rejected for that reason is repeated without the column,
because the books matter more than the setting — the setting still travels
inside the month itself and takes effect once the cache catches up.

The books live in the database, not in the browser. If the month list is empty
after signing in, the months were never uploaded rather than lost: load a backup
from **Settings → Load a sheet** and it writes every month up. Save a backup
after any large change — it is the only copy that does not depend on the
project.

### Undo

Everything that changes the books records the state it replaced. **Undo** then
appears next to Duplicate and Delete at the top of the month, naming what it
will undo — "Undo that change", "Undo starting a month" — and puts it back a
step at a time. **Ctrl+Z** (**⌘Z** on a Mac) does the same, except while the
cursor is in a box, where it stays the browser's own undo.

It is only there when there is something to undo, so an empty one never sits
around looking broken. A burst of the same kind of
change — typing into one box — collapses into a single step, or undo would walk
back through the letters of a name.

The history lives only as long as the page is open. It is a way out of a mistake
just made, not a record of the month; a backup is that.

### Wages paid here, and advances

Somebody on the payroll can take money during the month. It comes off **their
own pay first** — it is an advance on the salary, not money on top of it. Enter
it under **Taken already** on the Payrolls tab, against that person, or hand it
to them from **You paid this yourself** on the Distributions tab: pick the
person, type the amount, and it lands in the same place.

From there the split is automatic:

- Taken less than their pay → all of it is an advance. **Still owed** shows what
  is left of their salary.
- Taken exactly their pay → the salary is used up, nothing owed, no draw.
- Taken more than their pay → the excess is a **draw**: money beyond what they
  earned this month. The row turns and the month carries a warning naming the
  person and the amount.

Ticking **You pay them** means that person's whole pay is handed over on this
side, so it never has to be remitted. An advance is then part of that pay, not
an extra deduction — someone marked this way who has also taken an advance is
counted once, and only a draw beyond their pay adds to it.

"You paid this yourself" on the Distributions tab is for wages paid by hand to
somebody with no share of a client. A person on the payroll belongs in **Taken
already**, so their pay and what they have had of it stay in one place.

## Working with periods

- **+ Next period** rolls the current month forward: accounts, team and every
  split carry over, while hours, adjustments, status and transfers reset.
- **Import sheet** reads an existing mastersheet. Each month tab is parsed by
  header name (not by fixed column letters), including the division matrix,
  reimbursements and prior transfers.
- **Export Excel** writes one sheet per period plus a summary; **Export
  payouts** writes the payout register for the open period.
- **Backup** downloads the whole dataset as JSON.

Data is stored in the browser (`localStorage`) — it never leaves the machine.
Export or back up before switching devices.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static bundle in dist/
```

## The mark

`public/icon.svg` is the drawing everything else comes from: the browser tab
icon, `favicon.ico`, the home-screen icon, and — redrawn inline in
`src/components/Mark.tsx`, so it picks up the page's own font — the mark in the
rail and on the sign-in screen. Change the SVG, then run
`node scripts/icons.mjs` to render the PNG and `.ico` files again.

The mark's teal is `--brand` in `src/styles.css`, and every neutral in the
palette is mixed towards it. It does not change between light and dark — the
logo is one object — while `--accent` is its readable form on each paper.

## Sharing it with other people

Without any configuration the app is a local tool: whatever is in your browser is
yours, and there is nothing to sign in to. Point it at a Supabase project and it
becomes a shared book with real accounts and roles.

| Role | Can do |
|---|---|
| Administrator | edit the books **and** decide who has access |
| Can edit | edit the books |
| View only | read every figure, change nothing |

Access is by email address. Someone you add signs in with a one-time link sent to
that address — no passwords to set, forget, or leak. An address that is not on the
list sees nothing: **the database refuses the data, not just the page.** That
distinction matters — a login screen on a static site is decoration, because
anything the browser receives can be read. Here the rules live in Postgres
row-level security, so a viewer who opens dev tools and calls the API directly
still cannot write, and a stranger gets an empty result.

### Setting it up

1. Create a project at supabase.com.
2. Open **SQL Editor → New query**, paste `supabase/schema.sql`, change the email
   at the bottom to the address you sign in with, and run it.
3. In **Authentication → URL Configuration**:
   - set **Site URL** to your deployed address (`https://your-site.netlify.app`).
     It defaults to `http://localhost:3000`, and a sign-in link sent while that
     default is in place lands on a page nothing serves — the classic
     "localhost refused to connect" after clicking the email.
   - add the same address under **Redirect URLs**.
4. Required: set up your own SMTP, then send a six-digit code. The app signs
   people in with a code and nothing else — there is no link to click anywhere
   in it — so without this step nobody can get in.

   Since June 2026 a free project on Supabase's built-in email service **cannot
   edit its auth email templates** — the stock Magic Link mail carries only
   `{{ .ConfirmationURL }}`, so there is no code in it. Configuring custom SMTP
   restores template editing on any plan, free included, and lifts the built-in
   service's limit of a couple of messages an hour.

   Any provider with a free tier will do, but **without a domain of your own,
   use Brevo**: it verifies a single sender address with a code emailed to it,
   where Resend's sandbox sender (`onboarding@resend.dev`) delivers only to the
   Resend account holder — everyone else gets nothing, silently.

   In Brevo: add and verify the sender under **Senders, Domains & Dedicated
   IPs**, then take a key from **SMTP & API → SMTP → Generate a new SMTP key**
   (an SMTP key, not an API key), and note the **Login** shown on that tab.
   Then, in Supabase's **Project Settings → Authentication → SMTP Settings**:

   ```
   Sender email   the address you verified
   Sender name    CKO PM Payroll
   Host           smtp-relay.brevo.com
   Port           587
   Username       the Login from the SMTP tab
   Password       the SMTP key
   ```

   Sending from a free mailbox rather than a domain you control means no aligned
   SPF or DKIM, so the first few messages may land in spam. Check there before
   concluding nothing was sent.

   Then, in **Authentication → Emails → Magic Link**:

   ```html
   <h2>Sign in to CKO PM Payroll</h2>
   <p>Your code is <b>{{ .Token }}</b> — type it into the page that asked for it.</p>
   ```

   Leaving `{{ .ConfirmationURL }}` out entirely is the point: with no link in
   the email there is nothing to tap, nothing opens a second window, and a phone
   home-screen app works like everything else.

   Put the same body in **Confirm signup** as well. An address signing in for the
   first time does not exist yet, and Supabase sends that template rather than
   Magic Link for a new user — edit only one of the two and the first sign-in of
   every new person arrives as a link they cannot use.

5. Set two environment variables in Netlify (**Site configuration → Environment
   variables**), from **Project Settings → API**:

   ```
   VITE_SUPABASE_URL       https://<project>.supabase.co
   VITE_SUPABASE_ANON_KEY  <the anon / publishable key>
   ```

   The anon key is designed to be public; it grants nothing on its own.
6. Redeploy. Sign in as yourself, open **Access**, and add your partner's email
   as *View only* or *Can edit*.
7. Load the books once — *Import sheet or backup* — and they are shared with
   everyone who has access.

### On a phone home screen

Open the site in Safari, **Share → Add to Home Screen**. It installs as its own
app: full screen, its own icon, no browser chrome.

Signing in works there exactly as it does anywhere else: type the six-digit code
from the email. That is the whole reason the app uses a code and no link.

A home-screen app on iOS is a separate app with its own storage, and it can
never be what a link from Mail opens — a link would hand the sign-in to Safari,
a different app, and this one would never see it. A code is typed into the
window that asked for it, so none of that applies.

### If the email never arrives

Supabase's built-in email service is rate-limited to a handful of messages an
hour and is meant for testing. For real use, set your own SMTP under **Project
Settings → Authentication → SMTP Settings** — any provider will do. Until then,
expect delays and silent drops once you have sent a few.

Both keys absent, the app falls back to browser storage and behaves exactly as it
did before, which is what keeps the local copy and the preview working.

## Deploying

`netlify.toml` is set up: build `npm run build`, publish `dist`.

**From GitHub (recommended).** In Netlify, *Add new site → Import an existing
project*, pick this repository and the branch. Netlify reads `netlify.toml`, so
there is nothing to configure, and every push redeploys.

**By hand.** Run `npm run build` and drag the `dist` folder onto
app.netlify.com/drop.

### Starting a deployment with data in it

A fresh browser loads `./seed.json` from the site if one is there, so the app can
open on real periods instead of an empty month:

```bash
npm run seed -- public/seed.json <mastersheet.xlsx> [corrected.xlsx ...]
npm run build          # seed.json is copied into dist/
```

Later files win where two workbooks carry the same month, so name the corrected
one last.

`seed.json` is **not** in the repository, and the ignore rule keeps it out. That
is deliberate: a Netlify site is public to anyone with the URL, and the seed
holds client names, rates and payouts. Ship it only if the site is protected
(Netlify's password protection or an access control), or leave it out and import
the same file once through *Import sheet or backup* — the data then lives in your
browser and never reaches the web.

## Checking it still works

```bash
npm run build && node scripts/e2e-week.mjs   # a week stays in its own month
npx tsx scripts/week-checks.mts              # reading a pasted week
./scripts/rls-checks.sh                      # a private month is private
npm run build && node scripts/e2e-fresh.mjs  # an open page notices a newer version
npm run build && node scripts/e2e-fee.mjs    # a fee can be a percentage or a flat amount
npx tsx scripts/fee-checks.mts               # how each kind of fee is worked out
npx tsx scripts/payroll-checks.mts           # a whole month's pay, worked by hand
npm run build && node scripts/e2e-shared.mjs # a cost shared with a team member
npm run build && node scripts/e2e-carry.mjs  # last month's left to send, brought in
npm run build && node scripts/e2e-received.mjs # Received: fill in full, clear, clear all
```

The version a page is running is shown at the bottom of the rail — the commit it
was built from and the date. A page that has been open across a deploy, or a
phone's home-screen app the system suspended rather than closed, checks the
published page whenever it comes back to the front and offers to reload when a
newer version is out. Netlify posts no build status to GitHub, so that footer is
the quickest way to tell which version is actually on a screen.

`rls-checks.sh` runs `supabase/schema.sql` unchanged against a throwaway
Postgres, with `auth.jwt()` faked from a setting exactly as Supabase builds it,
and then asks the database itself who can see what. It is the only test here
that proves anything about privacy: everything else stubs Supabase at the
network boundary, which proves what the page does with an answer, never what the
database decides.


`scripts/e2e.mjs` drives the built app in a real browser: it imports a
mastersheet, exercises the Excel, payout and JSON exports, reads the exported
files back, then checks roll-forward, delete, reload persistence and the
allocation display.

```bash
npm run build
npm run e2e -- /path/to/PM_Mastersheet.xlsx
```

`scripts/e2e-auth.mjs` checks the access rules the page enforces — signed out,
signed in without access, viewer, editor, administrator — against a build
configured for Supabase, with Supabase itself stubbed at the network boundary:

```bash
VITE_SUPABASE_URL=https://stub.supabase.co VITE_SUPABASE_ANON_KEY=stub-key npm run build
npm run e2e:auth
```

It proves what the page does with each answer. What the *database* allows is
`supabase/schema.sql`, and is enforced there whatever the page renders.

`scripts/e2e-typing.mjs` types into a shared month the way people do — a pause
long enough for a save, then more typing while that save comes back as a live
change and the months are read again — and checks that what was typed is what
stays on screen and what the database ends up with. It runs against the same
stubbed build, with the realtime socket stubbed too:

```bash
VITE_SUPABASE_URL=https://stub.supabase.co VITE_SUPABASE_ANON_KEY=stub-key npm run build
npm run e2e:typing
```

## How time is read

A month reads its time column one of two ways, set in the header:

- **12.20 = 12 hours 20 minutes** — a timesheet's notation. `12.2030` is
  12 h 20 m 30 s; `12` is 12 hours. Minutes above 59 are flagged rather than
  quietly converted. This is the default for a month started in the app.
- **12.20 = 12.2 hours** — plain decimal hours. Months imported from a
  spreadsheet keep this, because a sheet that multiplied a rate by 12.2 meant
  12.2 hours; reading those numbers the other way would change every figure that
  has already been agreed.

Switching a month between the two changes what it earns. That is the point of
making it explicit.

## Money that never reaches you

Three different reasons an amount does not need sending, each recorded rather
than quietly netted off:

| On the page | What it means |
|---|---|
| Went straight to the company | the client paid the company's account directly, so neither the team's part nor the company's part passed through you |
| You paid it yourself | wages you handed over here — a person marked *You pay them*, plus anything drawn on top |
| Kept back this month | held rather than sent |

## Calculation reference

Nothing is rounded while it is being worked out — figures keep full precision
through the whole chain and are rounded once, where they are read. Rounding a
number mid-calculation carries its error into every total built on it.

Per account, in that account's own currency:

```
units          = sum(time entries)
gross          = rate × units
before fee     = rate × time + bonus
earned         = before fee − fee + adjustment
fee            = before fee × feePct                (a percentage fee)
               = feeFlat, when rate × time > 0, else 0   (a flat fee for the month)
freelancerPool = earned × freelancerPct        (company = earned − pool)
```

An account priced in USD converts once, at the period's rate; one settled in PKR
never touches the conversion at all.

Per person, and then for the period:

```
pay            = Σ over accounts (freelancerPool_PKR × share) + manual adjustment
owed           = Σ pay + payables outside the matrix + company share
still to remit = owed − reimbursements − pay kept local − held back − transfers made
```

Reimbursements are **subtracted**: that money was already spent on the receiving
side, so it never has to travel. The same goes for pay that stays where it is and
anything deliberately held back.

## Reconciliation

The importer is checked against every month tab of the mastersheet. Earned-PKR
and per-person pay match the sheet on all of them, to the rupee, except one cell:
January's Nick row, where the sheet hard-codes a PKR figure converted at three
different rates. The app flags that in the row's notes instead of silently
disagreeing — switch that account to PKR if you want the exact figure.

The September 2026 layout — a separate **Fee Deduction** column holding the fee
as a fraction — is read directly when present, so editing the hours afterwards
keeps the fee the user set rather than re-deriving it.
