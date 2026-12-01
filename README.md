# CRUX

A personal expense tracker that runs offline and installs to your phone's home screen.
It's plain HTML, CSS and JavaScript, with no build step, no backend, no accounts and no analytics.
Your data stays in this browser's IndexedDB on your device.

## What it does

- **Plan:** set up categories with an emoji, a colour and a monthly budget. You can add, rename, reorder and archive them.
  A budget change applies from the month you're viewing onward. Earlier months keep their budgets: they are
  stored per month and copied forward when a new month starts.
- **Quick add:** tap **+**, type the amount, tap a category, then tap Save. The date defaults to today, and you can add an optional note.
  You can edit or delete any entry, and Undo is offered after a delete.
- **Home:** this month's spending against the total budget, with a progress bar per category (amber at 80 %, red when over)
  and the latest entries.
- **History:** pick a month, filter by category, and search notes in one month or all months. Entries are listed by day.
- **Insights:**
  - Month to date against the same days last month, per category and in total.
  - Each completed month against the one before it, with a 6-month trend.
  - Budget used and remaining, per category and in total, with a per-day allowance.
- **Backup:** export a JSON file, or import one (CRUX shows what's in it and asks before replacing anything).
  A banner reminds you when your last export is more than 14 days old.

- **Goals:** savings and investments. A goal has a name, an optional target amount and date, an optional planned amount
  per month, and optional buckets (Savings account, FD, Liquid fund…). Log money added, or withdraw (a negative add).
  Each goal shows saved so far, % of target, what's left, this month against the plan, the monthly amount needed to
  reach the target by its date (only when both are set), and the split by bucket. Goal money is kept apart from
  expenses and never counts toward spending, budgets, month-to-date comparisons or trends. Insights shows one line,
  "Saved this month". Three goals are seeded with ₹0 targets.
- **Bills & renewals:** credit card dues, EMIs, insurance, subscriptions, bills. Each has a recurrence, a next due date
  and a warning window. Overdue (red), due soon (amber) and later are shown on the Bills screen, and Home shows an
  Upcoming card when something is overdue or inside its window. In-app only: there are no push notifications.
  Mark paid moves the date on and offers to log the expense (amount and category prefilled; the toggle defaults
  ON, but OFF for credit card dues so card bills aren't counted twice). Skip this one moves the date with no expense.
  EMIs count instalments down (paying counts one down whether or not it logs an expense; Skip doesn't) and archive
  themselves at zero or past their end date, with Undo. A bill that is past its end date but still overdue stays, since
  it is still owed. "Last day of the month" makes a bill's due day follow month length (28/29/30/31); switching it off
  keeps the date and turns it into a fixed due day.

- **Income:** log what comes in (Salary, Bonus, Other…) by month. A recurring income such as a salary has an expected
  amount and day (with the same month-end rules as bills, including "last day of the month"); Home shows it as
  "Income expected" and one tap on Received logs it, with Undo. Income is its own list: never an expense or a goal add,
  and never part of spending totals, budget bars or spending comparisons.
- **Month plan:** income expected (and received so far) − category budgets − planned goal contributions = unassigned,
  amber when over-planned. Leftover so far = income received − expenses − goal adds this month. **Allocate leftover**
  prefills each goal's remaining monthly plan in priority order (the order on the Goals screen; reorder with the
  arrows) and blocks allocating more than the leftover. It records goal entries in CRUX only; no real money moves.
  A compact version sits on Home.
- **Goal starters:** New goal offers Brother's education, Car, Travel fund, Honeymoon or Custom (none created by default).
- **Insights → Savings:** savings rate (goal adds ÷ income received; "—" when there's no income) for this month so far
  against the same days last month, and a 6-month income / spent / saved chart and table.

Amounts are stored as whole paise (integers), never as floating-point rupees. They are shown in INR with Indian digit grouping (₹1,25,000).

## Pay cycles (1.4.0)

- **Budget period** (Settings): *Pay cycle* (default for new installs) or *Calendar month* (exactly as before).
- A cycle starts on salary day, the Nth-last working day (Mon–Fri, default the second-last) of a month, skipping
  any holidays you list, and ends the day before the next one. Each cycle is named after the month holding most of
  its days (ties go to the later month): 29 Oct – 26 Nov is "November". The dates show under the name everywhere.
- Cycle starts are stored as data ("rule" or "confirmed"), so past cycles never change when the rule or holidays
  change. **Salary received** (Home, Month plan, the cycle picker) confirms the next start; a salary close to an
  expected start moves that start (late or early salary). A start can be edited later with a preview of which
  expenses move; overlapping, zero-length or same-named cycles are refused. Until confirmed, dates are "expected".
- Budgets are stored per cycle (carried forward; an edit applies from the cycle shown onward). Home, History,
  Insights (day-of-cycle comparison, completed cycles, 6-cycle trends), goals, bills ("due this cycle"), the salary
  (expected on the cycle's start), savings rate, leftover and allocation all follow cycles. Records keep real dates.
- Upgrading: an install with data stays on calendar months and offers the switch with a one-time summary of what
  moves. The calendar-month budgets are kept, so switching back restores them. Backups (schema 4) carry the cycles;
  older backups import in calendar-month mode.

## Values, net worth, payments and reports (1.5.0)

- **Goal values:** *Update current value* on a goal (one line per bucket) records today's real balance with a date,
  kept apart from adds. A goal shows what was put in against its current value (the latest value plus anything added
  since; what was put in when there's no value yet) and the gain or loss in ₹ and %. A value older than 35 days gets
  a gentle prompt to update it. Values and adds are never spending.
- **Goal ETA:** at the average add of the last 3 completed cycles (fewer if the goal is younger), the cycle the target
  will be reached and how that compares with the target date. Under 2 cycles of adds: "not enough data yet"; a pace of
  ₹0 or less: no estimate; a goal already reached says so.
- **Net worth** (menu): every goal's current value plus optional assets and loans (name, value, date; history kept),
  labelled as of the last update, with a 6-cycle trend that carries the last known value forward.
- **Payment mode:** Cash, UPI, Credit card or Debit card on every expense, as four chips under the categories on
  Add and Edit, starting on the last one used (so adding stays at three taps). Settings → Payment methods holds
  optional nicknames for cards and accounts ("Credit card 1"), each with a mode; a mode with two or more shows a
  second small selector, one with a single card uses it silently. Only a nickname is stored: anything with 12 or more
  digits is refused, in Settings and on import. Expenses from before 1.5.0 are "Unspecified" (not guessed): History
  has a filter for them across all cycles and a Select → Set mode bulk action (with Undo). History rows show the mode
  with its icon, and there's a mode filter.
- **Count in spending:** per category (the default for its new expenses) and per expense. Off leaves an expense out
  of budgets, totals, to-date comparisons, trends and the mode split. "CC Payment" is off by default (on upgrade its
  existing expenses stop counting too), so paying the card bill doesn't count card purchases twice; those entries
  read "Card bill: not counted as spending". Changing a category asks whether its existing expenses follow.
- **Insights → Paid by:** spending by mode for this cycle and the last, and "Credit card spend this cycle" to
  compare with the bill you're expecting.
- **Templates:** tick *Save as a template* when adding; templates (with their mode and card) appear as chips at the
  top of Add: +, template, Save. Notes autocomplete from past notes, and picking one brings back its mode.
- **People** (Settings → People): names or nicknames to lend to and more. Add, search, rename (shows everywhere),
  archive (hidden from pickers, history kept) and merge two into one, with a confirmation. Other screens choose a
  person with the same picker: search, autocomplete as you type, and "Add new". Lending will use it when it's built.
- **CSV** (Settings): expenses (with mode, card nickname and whether it counts), income, goal adds, goal values and bills as CSV files, all five in a ZIP or one at a
  time. Header row, ISO dates, rupees with 2 decimals; cells starting with = + - @ get an apostrophe so a spreadsheet
  never runs them as formulas. CSV is for reading; backups stay JSON.
- **Year** (menu): income, spent, saved, savings rate, top categories, best and lowest cycle for savings and each
  goal's change over the year. A year in progress counts to today; a year with nothing in it says so.

## Security

- **Export encrypted:** a backup protected by a passphrase (AES-256-GCM, key from PBKDF2-SHA-256 with 600,000
  iterations). Import recognises it and asks for the passphrase; a wrong one changes nothing.
- **App lock:** a 4–8 digit PIN (only a salted hash is stored, never in backups). Locks on opening, or after 1 or
  5 minutes in the background; wrong guesses are slowed down. It's a privacy screen: the data on the device is not
  encrypted. "Forgot PIN" can only erase CRUX's data.
- **Persistent storage:** Settings → Security shows whether the browser has agreed to keep CRUX's storage.
- The Content-Security-Policy and rendering audit, and the limits above, are written up in `SECURITY.md`.

## Look and feel

- **Design system:** every colour, size, radius, shadow and duration comes from CSS tokens at the top of
  `css/app.css`. Dark is the default; Settings → Appearance offers Light and System. A test reads the tokens and checks
  WCAG AA contrast for text and the amber/red/green states in both themes.
- **Icons:** one monoline SVG set (`js/icons.js`, paths from Lucide under the ISC licence: see `NOTICE`). Categories,
  goals and bill types show their icon in a rounded chip tinted with their colour; the icon colour is adjusted per theme
  only as far as contrast needs, and stored colours never change. No emoji is displayed anywhere (a test scans every
  rendered screen). Category and goal editors have an icon picker with search and colour swatches.
- **Upgrading to 1.3.0:** categories and goals gain an icon key, by exact name (anything unmatched gets "tag"); the old
  emoji stays in the data, so older versions and backups still work.

## Navigation

The tab bar is Home, History, **+**, Goals, Bills. Month plan, Income, Insights, Net worth, Year, Plan and Settings are in the menu (☰)
at the top right of every screen; Home links to the month plan, Insights and Plan too.

## Data and upgrades

IndexedDB database `crux`, version 5: `categories`, `budgets`, `entries`, `goals`, `goalAdds`, `bills`, `income`,
`incomeSources`, `cycles`, `cycleBudgets`, `snapshots`, `netItems`, `templates`, `instruments`, `people`, `meta`. Upgrades only add stores
(1.5.0 also gives every existing expense the mode "Unspecified" and sets CC Payment not to count in spending), so existing data is untouched; the browser test
builds real version-1, version-2 and version-4 databases and upgrades them. Backups are schema 5. Any older backup
still imports and keeps whatever it doesn't carry exactly as it is on the device (goals and bills, income, goal
values, net-worth items, templates, payment methods and people; its expenses come in as "Unspecified"), dropping only values or templates that would point at something the file
replaced.

## Run it locally

```bash
npm start            # http://localhost:8080
npm test             # unit tests (money, dates, budgets, goals, bills, backup, release checks), in several time zones
npm run test:browser # headless Chrome: the built site served under /CRUX/, end to end
npm run test:screens # every screen at 360/390/430 px in dark and light: overflow, 44px targets, no emoji (SHOTS=dir saves PNGs)
npm run icons        # re-render icons from js/brand.js
```

## Releasing

1. Bump the version in three places: `APP_VERSION` in `js/version.js`, `VERSION` in `sw.js`, and `version` in `package.json`.
   A test fails if they don't match. The service worker's cache is named after this version, so installed copies
   download the new files and show an "Update ready" banner.
2. If you add a file, add it to `ASSETS` in `sw.js`. A test fails if an app file isn't precached.
3. Push to `main`. GitHub Actions runs the tests, then deploys to Pages.

## Sharing the github.io origin with VANE

CRUX and VANE are both served from `https://<user>.github.io/`, so they share storage. Every name CRUX uses
starts with `crux`: the `crux` IndexedDB database, any localStorage keys, and the `crux-<version>` caches.
The service worker only handles requests under `/CRUX/` and only deletes its own caches. Tests check all of this.
