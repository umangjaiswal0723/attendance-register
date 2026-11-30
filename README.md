# Attendance Register (KIET)

A personal attendance dashboard for CyberVidya: overall %, per-subject "how many can I skip",
a projection planner, a leave log, and a leave-letter writer. Plain HTML/JS — no build step, no server, no database.

## Run it locally
    python3 -m http.server 8000     # then open http://localhost:8000
Click **try the demo** to see every tab with sample data.

## Deploy (Cloudflare Pages, free)
1. Push this folder (without `extension/` if you like) to a GitHub repo.
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick the repo.
3. Build command: *(leave empty)* · Output directory: `/`
4. You get `https://<name>.pages.dev`.

## Install the extension (needed for live data)
The browser blocks a website from calling CyberVidya directly. The extension (a) copies your login
token from the CyberVidya tab, (b) hands it to *your* page by message — never in the URL — and
(c) removes the `Origin`/`Referer` headers on API calls made *from your page only*.

1. Open `extension/manifest.json` and `extension/rules.json` and replace **both** `YOUR-APP.pages.dev`
   with your real domain. (Keep it your own domain only — don't use a wildcard.)
2. Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → choose the `extension` folder.
3. Open your site, click **open CyberVidya**, log in. Your site connects by itself.
   Tokens last about an hour; log in to CyberVidya again when the badge says expired.

No extension? Use **Paste a token** on the connect screen — but live calls will usually be blocked by the browser.

## Tests
    node --test tests/test.mjs

## Things to know
- **Verified:** the maths, the API response mapping, the full UI (demo + a faked CyberVidya API in a real browser).
- **Not verified:** a call against the real CyberVidya — I can't log in from here. The endpoints and field names come from
  a real DevTools capture and a public student project's code, but the timetable's exact date format is handled defensively.
  If a tab shows "timetable could not be fetched", open DevTools → Network on that call and send the response.
- Attendance = `numberOfPresent + numberOfExtraAttendance` out of `numberOfPeriods` (matches what CyberVidya shows).
- Each 50-minute slot counts as one class, including labs.
- Today's projection only includes classes that haven't started yet.
- Leaves, proofs and settings live in this browser's storage only. Clearing site data deletes them.
- Your CyberVidya session token is kept in `sessionStorage` (cleared when the tab closes). Never paste it anywhere public.
- Check KIET's ERP usage policy before sharing this with other students.
