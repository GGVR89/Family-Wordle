# Family Wordle

A free-to-run static phone PWA. No server, account, build step, paid API, or Python backend is needed. It is an independent family game, not affiliated with The New York Times. GitHub Pages and Supabase free tiers have their own limits and terms; availability, quotas and upstream APIs can change, so perpetual service cannot be guaranteed.

## Deploy on GitHub Pages

1. Create a GitHub repository and upload **all** files, including `.github`, `data`, `icons`, `scripts`, and the QR library. Choose a default branch such as `main`.
2. In **Settings → Actions → General → Workflow permissions**, select **Read and write permissions** and save.
3. In **Settings → Pages**, select **GitHub Actions** as the source. Push the files, or run **Actions → Publish Family Wordle → Run workflow** on the default branch. The workflow publishes the site and also runs the daily updater. Visit `https://<username>.github.io/<repo>/`.
4. On iPhone, open that URL in Safari, tap Share → Add to Home Screen. On Android, open it in Chrome and choose Install app or Add to Home screen. The Invite button shares a link or displays an offline QR code.
5. To enable the shared leaderboard, follow the Supabase steps below and push the config changes. Otherwise the game runs immediately in local demo mode.

### If you specifically want “Deploy from a branch”

In **Settings → Pages → Deploy from a branch**, select the default branch and `/ (root)`. GitHub does **not** trigger a Pages branch build when a workflow pushes using the built-in `GITHUB_TOKEN`, so read/write permissions alone are not sufficient for the automatic update. Create a free fine-grained personal access token with repository **Contents: read and write**, store it as the Actions secret `PAGES_PUSH_TOKEN`, and add an Actions repository variable `PAGES_BRANCH_DEPLOY` with value `true`. The updater will push with that token; Pages builds from the branch. A token can expire or be revoked and must be maintained. Alternatively use the recommended GitHub Actions source above without a personal token.

### Daily puzzle and offline behavior

The workflow runs at **05:00 UTC** and **04:00 UTC** daily, executing at Toronto midnight (05:00 in standard time, 04:00 in daylight time), and can be dispatched manually. GitHub may delay scheduled jobs. It first requests the NYT date-specific JSON server-side; if unavailable it attempts to parse wordlehintstoday.org and checks its displayed date and puzzle number. If either source changes or both fail, the workflow fails without overwriting the old file; inspect its Actions log and retry. Base64 in `data/daily.json` merely avoids accidental spoilers, not deliberate inspection.

The app uses Toronto's calendar date for everyone, not each phone's local midnight. If the matching JSON isn't available, a deterministic built-in fallback is used. **A puzzle's answer is fixed as soon as the game opens**, even if the official word arrives later; today’s leaderboard separates fallback from official games. The source and puzzle date are shown at the top. Starting tomorrow uses the latest available word. The service worker caches the app after the first successful online visit and attempts network-first daily data; a stale cached daily file is rejected. The fallback list and dictionary work offline. Installability requires HTTPS (or localhost); simply opening the HTML file is not equivalent to a hosted PWA.

The embedded dictionary combines 8,903 five-letter words from the public-domain [Stanford GraphBase word list](https://github.com/charlesreid1/five-letter-words) and [ENABLE](https://github.com/dolph/dictionary/blob/master/enable1.txt). It is a broad dictionary, **not** the NYT's exact or exhaustive accepted-guess list; some legitimate words may be missing, and some obscure words may be accepted. The day's answer is always accepted. Offline QR generation uses [qrcodejs](https://github.com/davidshimjs/qrcodejs), copyright 2012 davidshimjs, MIT licensed; see `QR-LICENSE.txt`.

## Optional shared family scores

1. Create a Supabase project on its free plan. Free projects may pause after inactivity and have quotas.
2. In the Supabase SQL Editor, run the **two-table SQL** below. In Project Settings → API (or Connect), copy the project URL and **anon / publishable legacy JWT key** into `SUPABASE_URL` and `SUPABASE_ANON_KEY` at the top of `app.js`; never use a service-role or secret key. Push your changes.
3. Each player opens Settings, enters a display name and saves it. Keep the same phone/browser data to retain that player's identity and local history. Scores and badges retry syncing when online; the app reports sync failures.

**Privacy and security:** the anonymous key and optional `FAMILY_PIN` are public in this static app. The PIN is only a casual UI gate, **not authentication**: anyone who can access the site/key can read, insert, or modify all shared scores and badge records. These policies intentionally allow anonymous access and are suitable only for non-sensitive, casual family play. Do not store private data; use authenticated users and restrictive per-user RLS for real access control. A name appears to everyone with project access. Anyone clearing browser storage loses local identity and unsynced data. This app does not prevent cheating.

```sql
create table public.scores (
  player_id uuid not null,
  player_name text not null check (char_length(player_name) between 1 and 24),
  puzzle_date date not null,
  puzzle_source text not null check (puzzle_source in ('official', 'fallback')),
  won boolean not null,
  guesses integer not null check (guesses between 1 and 6),
  seconds integer not null check (seconds >= 0),
  hard boolean not null,
  finished_at timestamptz not null,
  primary key (player_id, puzzle_date, puzzle_source)
);

create table public.achievements (
  player_id uuid not null,
  player_name text not null check (char_length(player_name) between 1 and 24),
  badge text not null check (char_length(badge) between 1 and 32),
  unlocked_at timestamptz not null,
  primary key (player_id, badge)
);

alter table public.scores enable row level security;
alter table public.achievements enable row level security;
grant usage on schema public to anon;
grant select, insert, update on public.scores, public.achievements to anon;
create policy "scores read" on public.scores for select to anon using (true);
create policy "scores insert" on public.scores for insert to anon with check (true);
create policy "scores update" on public.scores for update to anon using (true) with check (true);
create policy "achievements read" on public.achievements for select to anon using (true);
create policy "achievements insert" on public.achievements for insert to anon with check (true);
create policy "achievements update" on public.achievements for update to anon using (true) with check (true);
```

## Rules and statistics

Hard mode requires all green letters in their revealed positions and the minimum number of each green/yellow letter in later guesses; yellow letters are not required to move from their previous position, matching Wordle's hint-reuse rule. Enable it before the first guess. The timer measures wall-clock time from opening the day's board, including time away, and keeps recording when hidden. Streaks are consecutive Toronto puzzle dates. Today ranks solved first, then fewest guesses and fastest time; the family screen refreshes every 30 seconds while open. All-time ranks by wins, average guesses on wins, then total winning time. “Family Champion” unlocks on a player's device when it syncs while leading a completed daily leaderboard with at least two players. Early Bird and Night Owl use the phone's local time at completion. Local settings, game history and unsynced scores are stored in browser storage, so they are not automatically transferred between devices.
