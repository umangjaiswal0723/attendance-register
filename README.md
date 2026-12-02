# Attendance Register (KIET)

A personal attendance dashboard for CyberVidya: overall %, per-subject "how many can I skip",
a projection planner, a leave log, and a leave-letter writer. Plain HTML/JS — no build step, no server, no database.

## Run it locally
    python3 -m http.server 8000     # then open http://localhost:8000
Run it with the extension installed to log in. (For development, `K.demo()` in the browser console loads sample data.)

## Deploy (Cloudflare Pages, free)
1. Push this folder (without `extension/` if you like) to a GitHub repo.
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick the repo.
3. Build command: *(leave empty)* · Output directory: `/`
4. You get `https://<name>.pages.dev`.

## Install the extension (needed to log in)
The browser blocks a website from calling CyberVidya directly. The extension removes the `Origin`/`Referer`
headers on API calls made *from your page only*, so the login and attendance calls go through.

1. Open `extension/manifest.json` and `extension/rules.json` and replace **both** `YOUR-APP.pages.dev`
   with your real domain. (Keep it your own domain only — don't use a wildcard.)
2. Chrome -> `chrome://extensions` -> Developer mode -> **Load unpacked** -> choose the `extension` folder.
3. Open your site and log in with your CyberVidya username and password, then the OTP CyberVidya sends you.

Your password goes from your browser straight to CyberVidya. It is not stored anywhere; only the session token
is kept, in this tab's `sessionStorage`, and it is cleared when you log out or close the tab.
If you are already logged in to CyberVidya in another tab, the extension can also pass that session to your page automatically.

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
