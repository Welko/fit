# Reps

A small personal fitness tracker. Static site (plain HTML/CSS/JS, no build step) on
GitHub Pages; Supabase (Postgres + Auth + Storage) as the backend. The browser
talks to Supabase directly and Row Level Security protects all data.

Live site: https://welko.github.io/fit/

## Layout

| Path | What |
| --- | --- |
| `index.html` | Page shell; loads supabase-js, `config.js` and `js/main.js` |
| `js/main.js`, `js/router.js` | Start-up, login state, screen routing (`#/history`, …) |
| `js/views/` | One module per screen |
| `js/data/` | Data: kept on the phone first, synced with Supabase (see Offline) |
| `js/ui/` | Shared pieces: dialogs, exercise grid, chart, toast |
| `css/` | Styles: base, shared components, screens |
| `config.js` | Supabase project URL + **publishable** key (public by design) |
| `manifest.webmanifest`, `icons/` | Add-to-home-screen support |
| `supabase/migrations/` | Database schema, RLS, storage bucket, seed data |
| `supabase/tests/rls_test.sql` | RLS tests (runs in the SQL editor, rolls back) |
| `supabase/functions/mcp/` | MCP server (Edge Function) for AI apps |
| `oauth.html`, `js/oauth.js` | Consent page where a user connects an AI app |
| `watch/garmin/` | Garmin watch app (Connect IQ, Monkey C); `supabase/functions/watch` connects it |
| `.github/workflows/pages.yml` | Deploys the site on push to `main` |
| `.github/workflows/keepalive.yml` | Daily ping so the free project is not paused |
| `tests/offline/` | Offline and bad-connection tests: the app against a fake Supabase |
| `js/steps.js`, `tests/rules/` | Shared rules for stepping numbers (0 clears); examples every app must match: `node tests/rules/run.js` checks the phone/watch page and that the Garmin copy (`watch/garmin/source/TestsSteps.mc`, written by `node tests/rules/garmin.js`) is current |
| `watch.html` | Watch page: for now a clickable demo of the watch flow with sample plans; sends nothing |
| `watch-test.html` | Watch browser check page (what a watch's web view supports) |

**Never commit the Supabase secret / `service_role` key.**

## Offline

The app works the same with or without a connection; the screen never waits
for the network.

- **Phone first.** Every change is applied on screen and stored on the phone
  (IndexedDB) at once. Trainings are kept by `sync.js` (change by change,
  `sync_training()`, 0019); everything else (new exercises and photos,
  favourites, plans, goals, weight step, resolved issues) waits in the outbox
  (`outbox.js`), in order. Every change can be sent twice without harm.
- **One sender** (`net.js`): one request at a time, each giving up after 15 s
  (`supabase.js`); after a failure it tries again after 2 s, 5 s, … up to a
  minute, and at once when the phone is back online or the app comes to the front.
- **Opening**: from the copy on the phone (`mirror.js`), then the server's
  newest data in the background, with the waiting changes on top. Only the first
  login on a phone waits for the server.
- **Made offline**: new exercises and plans get a temporary id (below 0) until
  the server makes the real one; trainings and plans that use them wait for it.
  Plans have a client id (0020) and are saved whole by `save_plan()`.
- **Refused** changes (a check failed) are set aside in Settings → Unsaved
  changes (try again or discard), with a warning on Home; the rest goes on.
- **Login gone** (expired or revoked): the app goes on with what is on the
  phone and keeps the changes until you log in again (banner at the top).
- Settings says "N changes not saved yet" only while changes wait without a
  connection. The Admin page has a log (`diag.js`) of connection problems and
  freezes on that phone, to copy when something went wrong.

### Offline tests

`tests/offline/` runs the real app in a phone-sized Chromium against a fake
Supabase that can be offline, hang, lose answers or refuse. It needs Playwright
(installed in Claude's cloud sessions); then:

```sh
cd tests/offline && npm install && node run.js   # or: node run.js "flaky"
```

It ends with `ALL OFFLINE TESTS PASSED`. Two extra checks:

- `REPLAY=1`: everything each test sent is sent again, as the same user, to a
  local Postgres with all migrations (RLS, `sync_training()`, `save_plan()`,
  the checks); the real database must end up like the fake (`replay.js`).
- `OLD_APP=<checkout of the previous version>`: that version must still open,
  show and send what this one left on the phone (going back stays possible).

## Auth

- Login with a 6-digit email code (`signInWithOtp` + `verifyOtp`, type `email`), not
  a magic link: an iPhone home-screen app has storage separate from Safari.
- Sessions persist; log in once per device. "Log out" only logs out that device.
- Public sign-ups are disabled; users are invited from the Supabase dashboard
  (Authentication → Users → Invite user).
- The built-in Supabase email sender only delivers to your organisation's team
  members and has a very low hourly limit. Set up custom SMTP (e.g. Resend) before
  inviting anyone else.

## Roles

- `profiles.is_admin`: can edit every exercise, upload exercise images and open the
  Admin page (crown on Home). Set only in the dashboard:
  `update public.profiles set is_admin = true where id = (select id from auth.users where email = '...');`
- Exercises are archived or deleted only by the admin, in the dashboard. Trainings
  can be archived by their owner; only the admin deletes them.

## Database changes

Migrations live in `supabase/migrations/` and are run by hand in the Supabase SQL
editor, in order. To test locally with a plain Postgres:

```sh
createdb reps_test
psql -d reps_test -v ON_ERROR_STOP=1 -f supabase/tests/local_stub.sql \
  -f supabase/migrations/0001_init.sql -f supabase/migrations/0002_break_started_at.sql \
  -f supabase/migrations/0003_training_note.sql \
  -f supabase/migrations/0004_set_continues.sql -f supabase/migrations/0005_plans.sql -f supabase/migrations/0006_plan_abbr_emoji.sql \
  -f supabase/migrations/0007_exercise_times.sql -f supabase/migrations/0008_weekly_goals.sql \
  -f supabase/migrations/0009_one_colour_scheme.sql -f supabase/migrations/0010_offline_trainings.sql \
  -f supabase/migrations/0011_plan_sets_range.sql -f supabase/migrations/0012_set_rest.sql -f supabase/migrations/0013_anyone_adds_exercises.sql -f supabase/migrations/0014_break_rows.sql -f supabase/migrations/0015_drop_rest_seconds.sql \
  -f supabase/migrations/0016_private_creator.sql -f supabase/migrations/0017_ai_app_limits.sql \
  -f supabase/migrations/0018_admin.sql -f supabase/migrations/0019_row_sync.sql -f supabase/migrations/0020_plan_client_id.sql \
  -f supabase/migrations/0021_watch.sql -f supabase/migrations/0022_counts_previous_week.sql \
  -f supabase/migrations/0023_plan_shares.sql \
  -f supabase/tests/rls_test.sql
```

`rls_test.sql` can also be pasted into the Supabase SQL editor: it uses fake users
inside a transaction that is rolled back, and ends with `ALL RLS TESTS PASSED`.

## Admin page

The crown on Home (admins only) opens `#/admin`:

- **Invite someone**: calls the `invite` Edge Function (deploy with JWT verification
  off). It checks the caller is an admin, then sends Supabase's invitation email with
  the service role key, which Supabase gives the function and which never reaches the
  browser. At most 10 a day. Supabase's built-in email only reaches members of the
  Supabase team: set up custom SMTP (Authentication → Emails → SMTP) to invite others.
- **Usage**: `admin_usage()` (0018) returns totals only (database and storage size,
  accounts, active users and trainings in the last 30 days, AI calls today), shown
  against the free plan. Data sent and function calls are only in the Supabase
  dashboard, so the page links there.

## AI apps (MCP)

`supabase/functions/mcp` is a remote MCP server, so a user can tell an AI app
(e.g. Claude) to read and log their training. Tools: `list_exercises`,
`get_trainings`, `weekly_progress`, `list_plans`, `log_training`,
`update_training`, `archive_training`, `create_plan`, `update_plan`, `delete_plan`.
It uses the user's own token and the publishable key, so RLS applies exactly as
in the app. AI apps cannot add or change exercises.

Limits per user (0017, enforced in the database): 10 tool calls a minute and 40 a
day; 5 new trainings or plans a day; 20 changes (updates, archiving, deleting
plans) a day. `get_trainings` returns at most 15 trainings; a training has at most
30 exercises and 100 sets. Sized so 10 users at these limits stay within the
Supabase Free Plan: about 2 GB of the 5 GB monthly egress, ~25k of 500k function
calls, and ~50 MB a month of database growth (500 MB limit).

Login is Supabase Auth's OAuth 2.1 server (beta). Setup, once:

- Dashboard → Authentication → OAuth Server: enable it, Authorization Path
  `/oauth.html`, allow dynamic client registration.
- Authentication → URL Configuration: Site URL `https://welko.github.io/fit`
  (the consent page is Site URL + path).
- Deploy the function with JWT verification **off** (it checks tokens itself and
  answers 401 with the metadata URL): `supabase functions deploy mcp --no-verify-jwt`.

Connect: in Claude, Settings → Connectors → Add custom connector, URL
`https://tpwvkixdxrsszkrtdnrw.supabase.co/functions/v1/mcp`. Log in on the consent
page and Allow. Settings in the app lists connected apps, with Disconnect.

## Garmin watch

`watch/garmin` is a Connect IQ app (Forerunner 970 and 165, vívoactive 5 and 6).

- Connecting: Log in on the watch shows a 6-digit code (from the `watch` Edge Function);
  in Reps, Settings → Smart watches → Add Garmin (or Add Apple Watch), type it and tap Connect. The function then
  gives the watch a normal login of that user (its own session), which the watch keeps and
  refreshes. Connected watches are listed in `public.watches`; Disconnect ends the watch's
  session. Deploy the function with JWT verification off (the watch has no login yet):
  `supabase functions deploy watch --no-verify-jwt`.
- Saving: `sync_training()` in the phone's batch format (source `garmin`). Reading:
  `watch_data()`, `watch_training()`, `watch_poll()` (0021; the watch can only receive JSON
  objects, not lists). It asks for changes every 8 s.
- Build with the Connect IQ SDK: `monkeyc -f watch/garmin/monkey.jungle -d fr970 -o reps.prg
  -y developer_key.der` (the developer key is never committed). Unit tests run in the
  simulator: build with `--unit-test`, then `monkeydo reps.prg fr970 -t`.

## Keep-alive

Free Supabase projects are paused after about a week without database activity. The
`keepalive` workflow calls `rpc/ping` daily with the publishable key. If it starts
failing, restore the project in the dashboard.
