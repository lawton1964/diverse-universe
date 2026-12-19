# Putting Diverse Universe on Google Play

The app is already set up for this. When you're ready, these are the steps. Nothing here needs doing until you decide to publish.

## Already done in the app

- Installable web app: manifest, offline service worker, 512px and maskable icons
- Store screenshots (1080×1920) and the 1024×500 feature graphic, in the `store/` folder
- Privacy policy: `https://lawton1964.github.io/diverse-universe/privacy.html`
- Account deletion page: `https://lawton1964.github.io/diverse-universe/delete-account.html`
- In-app account deletion (Google requires this for any app with accounts)
- Adults-only (18+) audience, no ads, no tracking

## Before you publish

1. **Contact email.** Add a support email to the privacy and delete-account pages. At the moment they point to the GitHub project page. Ask Claude to swap it in.
2. **Password reset emails (recommended).** Set up a free email sender in Supabase → Authentication → SMTP Settings. Brevo or Resend both work. Then set `emailCodes: true` in the app, so people can reset forgotten passwords themselves.

## Step 1: Google Play developer account

- Sign up at play.google.com/console. It costs US$25 once, and you'll need ID verification.
- New personal accounts need **12 testers opted in for 14 days in a row** before going public. Your friends can be those testers.

## Step 2: Build the Android package

1. Go to **pwabuilder.com** and enter `https://lawton1964.github.io/diverse-universe/`.
2. Choose **Package for stores → Android → Google Play**.
   - Package ID: `io.github.lawton1964.diverseuniverse`
   - App name: Diverse Universe
   - Keep "Signing key: new".
3. Download the zip. It contains:
   - the `.aab` file you upload to Play
   - your signing key, which you **must keep safe**: store it in a password manager
   - an `assetlinks.json` file

## Step 3: Link the app to the website (removes the browser bar)

Android checks a file at `https://lawton1964.github.io/.well-known/assetlinks.json`. That's the root of your GitHub Pages, so it needs a repository called `lawton1964.github.io`. Ask Claude to create it and add the file from Step 2. If you use Play App Signing, also add the SHA-256 fingerprint shown in Play Console → Setup → App signing.

## Step 4: Play Console listing

**App name:** Diverse Universe

**Short description (80 characters max):**
Calm focus and one thing at a time, made with ADHD and dyslexic minds in mind.

**Full description:**
> Too much in your head? Diverse Universe is a calm focus app that shows you one thing at a time. It's built with ADHD and dyslexia in mind.
>
> GET IT ALL OUT
> • Brain dump: type it, say it, or snap a photo of your handwritten notes. Messy is fine.
> • It sorts the pile into a short list, and parks the "someday" ideas for later.
> • Print a Today sheet for pen-and-paper days, then snap it at night to tick things off in the app.
>
> START WITH ONE THING
> • Today opens on a single task with a big Begin button. The rest can wait.
> • Focus for 25, 45, 60 or 90 minutes. A warm ring fills while you work, and you can pause any time.
> • Stuck? Get tiny first steps, or start with just 10 minutes.
>
> DRIFTED? CLIMB OUT
> • Tap Rabbit hole, park what pulled you in, and climb back to your one thing. No guilt.
> • Want to explore on purpose? Take an approved dive with a timer that calls you back.
>
> EVERY FINISH COUNTS
> • Tick something off and a gold star flies to your wins.
> • Streaks and badges for tasks, focus time and every rabbit hole you climbed out of.
>
> ASK FOR A HAND
> • Send a task by WhatsApp, Messenger, text or email.
> • They open a simple page and tap Done, More time or Can't do it. No app or login needed on their side.
>
> BIG PLANS AND LIFE ADMIN
> • Break a project into small steps with dates and owners, and see it on a timeline.
> • Keep bills, appointments and bookings together in date order.
> • Goals and habits for the week and month, with kind reflections.
>
> NOTICE HOW YOU'RE GOING
> • Ten-second mood check-ins, and a simple sleep log.
> • An end-of-day check-in at the time you choose.
> • Reminders before anything you give a time to, and the evening before a bill or appointment.
>
> EASY ON THE EYES
> • Soft colour palettes, dark mode, bigger text and reading-friendly fonts.
>
> Early access: everything is free while we get ready. After that, new accounts get 7 days with everything on, no card needed, then choose a monthly plan. Base covers your tasks, focus timer, reminders and sync. Everything adds AI help, projects, Life admin, goals and sending tasks. Your list is always yours: even without a plan you can see it, tick things off and export it.
>
> Diverse Universe is a focus and wellbeing tool. It is not a medical device and does not diagnose or treat any condition.

**Category:** Productivity · **Tags:** focus, habits, planner

**Graphics:** `icons/rabbit-play-store-icon-512.png` (app icon), `store/feature-graphic.png`, `store/screenshot-1` to `-8` (phone, 1080 × 1920)

## Step 5: App content forms (suggested answers)

| Form | Answer |
|---|---|
| Privacy policy | the privacy.html link above |
| Ads | No ads |
| App access | All features available without special access. Accounts are optional and free. Give reviewers a test login if asked. |
| Target audience | 18+ |
| Health apps | It's a productivity/wellbeing app, not a medical one. Don't claim it treats ADHD. |
| Account deletion | Yes. In-app, plus the delete-account.html link |

**Data safety form:**

| Data type | Collected? | Shared? | Purpose | Optional? |
|---|---|---|---|---|
| Email address | Yes (only with an account) | No | Account management | Yes |
| Health and fitness → other health info (feelings check-ins) | Yes (only with an account) | No | App functionality | Yes |
| App activity → other user-generated content (tasks, goals, notes) | Yes (only with an account) | No | App functionality | Yes |

- Encrypted in transit: **Yes**
- Users can request deletion: **Yes**
- Data from the optional AI coach goes from the device straight to the AI provider the user chose, using their own key, so it isn't collected by you. Mention it in the description, as the privacy policy already does.

## Step 6: Testing, then production

Create a **closed testing** track, add your 12+ friends' Google emails, and ask them to opt in with the link and keep the app installed for 14 days. Then apply for production access.

---

These steps reflect Google Play's rules as of December 2026. Check Play Console for anything that has changed. Not legal advice.

## Android build (how it works now)

- `android/` is the Trusted Web Activity project (package `io.github.lawton1964.diverseuniverse`), generated with Bubblewrap core.
- GitHub Actions (`.github/workflows/android.yml`) builds an **unsigned** `.aab` on every change to `android/` and puts it on the `android-build` branch.
- The same build signs the bundle when the repo secrets `UPLOAD_KEY_BASE64` and `UPLOAD_KEY_PASSWORD` are set (GitHub → Settings → Secrets and variables → Actions). Chris has a backup copy of the **upload key**. If it's ever lost, request an upload key reset in Play Console → App integrity.
- To release an update of the Android wrapper, bump `versionCode` and `versionName` in `android/app/build.gradle` and `android/twa-manifest.json`. Web changes to the app itself need no Android update.
- From 1.0.5 the app opens `https://app.diverseuniverse.org`. Its ownership file is `cloudflare/assetlinks.json` in this repo. (Up to 1.0.4 it was the `lawton1964.github.io` repo: keep that file until every tester has updated.) It must list both the upload key and the Play app-signing key SHA-256 fingerprints.

## Plans and the payment switch (17 Dec 2026)

- **Trial:** 7 days, everything on, no card. The app runs it itself, from the day the account is made.
- **Base A$2.49 a month:** tasks, focus, Park, Mood, Sleep, Wins, reminders, sync.
- **Everything A$5.99 a month:** Base, plus AI help, projects, Life admin, goals, sending tasks.
- **No plan:** people can always see, tick off and export what they have. They can't add or start new things.
- Server settings are in the `app_config` table: `plus_gate` (false = everything is free for everyone), `trial_days`, `trial_from`.
- **On launch day:** set `trial_from` to that date first, so everyone who is already using the app gets a fresh 7 days, then set `plus_gate` to true.
- **Don't switch `plus_gate` on until Google Play payments work.** Still to build: the two subscription products in Play Console, the purchase button, and a server check that writes `plus_until` and `tier` into `plus_status`.
