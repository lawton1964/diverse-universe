# Diverse Universe — install guide

A calm focus app with a built-in coach. It works offline. Your data stays on your device.

## What's in this folder

| File | What it does |
|---|---|
| `index.html` | The app |
| `manifest.webmanifest` | Gives the app its name, icon and shortcuts when installed |
| `sw.js` | Makes the app open with no internet |
| `icons/` | App icons |

Keep these files together.

---

## Step 1 — Put it online (one time, free)

Phones and computers only offer **Install** for apps that open from a secure web address (`https://`).
The app has no server and no database, so any free static host works.

**Option A — Netlify Drop (fastest, needs a computer)**

1. On a computer, unzip this folder.
2. Go to **app.netlify.com/drop**.
3. Drag the whole `Diverse Universe` folder onto the page.
4. Sign in (free) so the site is kept. You get an address like `https://something.netlify.app`.

**Option B — GitHub Pages**

1. Make a new repository and upload these files to it.
2. Go to **Settings → Pages**, choose the `main` branch, and save.
3. Your address will be `https://<your-username>.github.io/<repo-name>/`.

Anyone with the address can open the app. They only see **their own** data, never yours.

## Step 2 — Install it

Open your address, then:

- **iPhone / iPad (Safari):** Share → **Add to Home Screen**
- **Android (Chrome):** ⋮ menu → **Install app**
- **Windows / Mac (Chrome or Edge):** the install icon in the address bar, or the **Install App** button in the app

Once installed it opens in its own window with its own icon, and works with no internet.
Long-press (phone) or right-click (computer) the icon for shortcuts: **Timer**, **Coach**, **Park a Tangent**.

### Updating
Upload the new files to the same place. The app picks up the update the next time it is opened with internet, and shows a message.

### Locked-down work PC?
You can still double-click `index.html` to use it straight from the folder. Everything works except installing and voice input.

---

## Accounts & syncing between phone and PC

- Tap **Sign in** at the top (or **Create account** on the welcome card). It's email and password, free.
- Everything syncs automatically: tasks, goals, habits, wins, feelings and more. Open the app on another device, sign in, and it's all there.
- Edits made offline sync when you reconnect. Edits made on two devices at once are combined, so nothing is lost.
- Some settings stay on each device: Work-Safe mode, sound, text size and the timer.
- **Shared or work computer?** Use **Sign out & clear** when you're done. You can also untick *Keep syncing while Work-Safe is on* for that device.
- **Delete my account** removes your account and all cloud data straight away.

Data is stored with Supabase (Sydney). Each person can only ever read their own data. See `privacy.html`.

## The AI Coach

The coach has two modes. You switch with the pill under the app name.

**Offline / Work-Safe (default)**
- The built-in coach answers using your tasks, burrow and feelings.
- The AI coach never runs. If you're not signed in, the app makes no network calls at all. If you are signed in, cloud sync keeps running unless you turn it off for that device in your account.

**Online AI**
- Uses Claude (Anthropic) or Gemini (Google) for smarter, more personal replies.
- Each message sends the AI your tasks, parked tangents, recent feelings check-ins and the chat so far, so it can coach you on your real day.
- If the AI can't be reached, the built-in coach answers instead. You are never left without a reply.

**Set it up**
1. Get an API key:
   - Claude: **console.anthropic.com** → API Keys
   - Gemini: **aistudio.google.com** → Get API key
2. In the app: **Coach → ⚙ settings**. Choose the provider and paste the key.
3. Tap **Test Key**, then **Save**.
4. Turn off **Work-Safe** (the pill under the app name).

**How the coach replies**
- 2 to 4 short, plain sentences, ready to be read aloud.
- Always one small next step you can start in 5 minutes.
- Uses the Do / Delegate / Coach lens, and nudges you when you're doing work someone else could own.
- May add buttons such as **Open Timer** or **Park Tangent**.
- It is a focus coach, not a therapist. If you mention serious distress, it points you to someone you trust or Lifeline (13 11 14).

**Keeping your key safe**
- The key is saved only in this browser on this device.
- It is **not** in backups, `.txt` summaries or the copied summary.
- **Forget this key** in settings removes it.
- Set a monthly spending limit on your API account. That caps any cost if the key is ever misused.
- Check your workplace's rules before sending work information to an outside AI. Use Work-Safe mode when in doubt.
