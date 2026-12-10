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
Calm focus, wins and rabbit-hole rescue for busy, brilliant brains.

**Full description:**
> Diverse Universe is a calm, colourful focus companion built for brains that love a tangent.
>
> • Morning Lock-In: pick 3–5 Top Priorities and tag each one Do, Delegate or Coach.
> • The FOCUS-O-MATIC: a cartoon plunger focus timer with fun sounds and confetti when you finish.
> • Rabbit holes: fell in? A little explorer rabbit helps you climb out, park the tangent and reset. Or take an "approved dive" with a timer that pulls you back.
> • Wins: every task, focus block and habit is celebrated, with streaks, a weekly chart and badges.
> • Goals & habits: a few weekly and monthly goals, daily habits, and kind reflections when something gets in the way.
> • Feelings check-ins with faces, energy batteries and your week at a glance.
> • Built-in offline coach, plus an optional online AI coach using your own key.
> • Dyslexia-friendly: soft colours, extra spacing mode and six calm themes.
> • Works offline. Optional free account to sync between phone and PC.
>
> Diverse Universe is a focus and wellbeing tool. It is not a medical device and does not diagnose or treat any condition.

**Category:** Productivity · **Tags:** focus, habits, planner

**Graphics:** `icons/rabbit-play-store-icon-512.png` (app icon), `store/feature-graphic.png`, `store/screenshot-*.png`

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
