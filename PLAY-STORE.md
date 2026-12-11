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
Calm focus, kind reminders and one thing at a time, for ADHD and dyslexic minds.

**Full description:**
> Diverse Universe is a calm focus app for busy, brilliant brains, built with ADHD and dyslexia in mind.
>
> ONE THING AT A TIME
> • Today shows just your one thing and a big, calm Begin button. The rest of the list waits until you want it.
> • Stuck? Tap "I'm stuck" and get tiny first steps you can actually start.
> • Focus blocks of 25, 45, 60 or 90 minutes, with an optional cartoon timer for fun-mode days.
>
> GET IT OUT OF YOUR HEAD
> • Brain dump: talk, type or snap a photo of your handwritten notes, and it's sorted into a short list.
> • Print a Today sheet for pen-and-paper days, then snap it at night to tick things off in the app.
> • Park tangents and ideas so your brain can let go.
>
> BIGGER THINGS, SMALL STEPS
> • Projects for a holiday, a job hunt, a move or a big work task, with starter steps and a next step always in view.
> • Send any step to Today. Export your projects to Excel.
> • Goals and habits for the week and month, with kind reflections instead of guilt.
>
> NOTICE HOW YOU'RE GOING
> • Mood check-ins with friendly faces and energy levels.
> • Log your sleep score and see how sleep links to your focus.
> • Wins, streaks and badges for every task, focus block and rabbit hole you climbed out of.
>
> GENTLE, NOT NAGGING
> • An end-of-day check-in at the time you choose.
> • Optional nudges, never more than two a day, with quiet hours.
> • One calm, non-cheesy reminder line at the top of Today.
>
> EASY ON THE EYES
> • Six soft colour palettes and a dark mode, plus a bigger text and spacing option for dyslexia.
> • A one-minute set-up guide that tunes everything to what you need.
>
> Free to download. Your list, focus timer, Park, Mood and Wins are always free. Diverse Universe Plus adds AI help, sync between phone and PC, goals and habits, and extra colours and reminders. Plus starts with a 14-day free trial.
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
- The bundle is then signed with the **upload key**, which is kept off GitHub. Chris has a backup copy. If it's ever lost, request an upload key reset in Play Console → App integrity.
- To release an update of the Android wrapper, bump `versionCode` and `versionName` in `android/app/build.gradle` and `android/twa-manifest.json`. Web changes to the app itself need no Android update.
- `https://lawton1964.github.io/.well-known/assetlinks.json` (repo `lawton1964.github.io`) must list both the upload key and the Play app-signing key SHA-256 fingerprints.
