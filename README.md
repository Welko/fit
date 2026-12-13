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
| `js/data/` | Loading and saving through Supabase |
| `js/ui/` | Shared pieces: dialogs, exercise grid, chart, toast |
| `css/` | Styles: base, shared components, screens |
| `config.js` | Supabase project URL + **publishable** key (public by design) |
| `manifest.webmanifest`, `icons/` | Add-to-home-screen support |
| `supabase/migrations/` | Database schema, RLS, storage bucket, seed data |
| `supabase/tests/rls_test.sql` | RLS tests (runs in the SQL editor, rolls back) |
| `.github/workflows/pages.yml` | Deploys the site on push to `main` |
| `.github/workflows/keepalive.yml` | Daily ping so the free project is not paused |

**Never commit the Supabase secret / `service_role` key.**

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

- `profiles.is_editor`: can add/edit exercises and upload exercise images. Set only by
  the admin: `update public.profiles set is_editor = true where id = (select id from auth.users where email = '...');`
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
  -f supabase/tests/rls_test.sql
```

`rls_test.sql` can also be pasted into the Supabase SQL editor: it uses fake users
inside a transaction that is rolled back, and ends with `ALL RLS TESTS PASSED`.

## Keep-alive

Free Supabase projects are paused after about a week without database activity. The
`keepalive` workflow calls `rpc/ping` daily with the publishable key. If it starts
failing, restore the project in the dashboard.
