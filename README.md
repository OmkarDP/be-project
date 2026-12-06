# Agentic Booking — Live Multi-Platform Browser Automation Hub

A centralized, form-driven browser automation platform built with **Node.js**, **Express**, **WebSockets (`ws`)**, and **Playwright (`playwright-core`)**. It provides a web dashboard (`http://localhost:4000`) to configure, launch, and monitor live **Google Chrome** booking workflows on **BookMyShow** (`https://in.bookmyshow.com`) and **RedBus** (`https://www.redbus.in`).

> **Human-in-the-Loop Payment Safety:** Both automation pipelines execute up to the live checkout / payment gateway page and **stop before any payment is made**. Chrome remains open for a configurable window so the user can inspect the selected seats and fare, handle any manual verification or CAPTCHA, and complete payment themselves.

---

## Table of Contents

- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [How Execution Works End-to-End](#how-execution-works-end-to-end)
- [Backend Server, API & WebSocket Protocol](#backend-server-api--websocket-protocol)
- [Frontend Dashboard (`apps/automation-hub/public`)](#frontend-dashboard-appsautomation-hubpublic)
- [BookMyShow Live Pipeline (`playwright/runners/bookmyshow.cjs`)](#bookmyshow-live-pipeline-playwrightrunnersbookmyshowcjs)
- [RedBus Live Pipeline (`playwright/runners/redbus.cjs`)](#redbus-live-pipeline-playwrightrunnersredbuscjs)
- [Generated Runtime Artifacts](#generated-runtime-artifacts)
- [Prerequisites & Setup](#prerequisites--setup)
- [Running the Application & Direct CLI](#running-the-application--direct-cli)
- [Screenshots & Visual Walkthrough](#screenshots--visual-walkthrough)
- [Testing & Code Quality](#testing--code-quality)
- [Troubleshooting & Operational Notes](#troubleshooting--operational-notes)

---

## System Architecture

```text
+-------------------------------------------------------------------+
|  Browser UI (http://localhost:4000)                               |
|  apps/automation-hub/public/ (index.html, app.js, style.css)      |
|   - Platform selector (BookMyShow / RedBus)                       |
|   - Parameter forms + client-side validation + confirm() guard    |
|   - Live WebSocket console (/ws)                                  |
+-------------------------------+-----------------------------------+
                                | HTTP POST /api/run & WS /ws
                                v
+-------------------------------------------------------------------+
|  Automation Hub Server (apps/automation-hub/server.ts)            |
|   - Validates platform via run-dispatch.ts (resolveRunRequest)    |
|   - Enforces single-job lock (isRunning -> HTTP 409 if busy)      |
|   - Broadcasts start / log / finish events to all WS clients      |
|   - Dispatches via production-runner.ts                           |
+-------------------------------+-----------------------------------+
                                | child_process.spawn(node, [...args])
                                v
+-------------------------------------------------------------------+
|  Live Playwright Runners (playwright/runners/*.cjs)               |
|   - bookmyshow.cjs -> https://in.bookmyshow.com (8-step flow)     |
|   - redbus.cjs     -> https://www.redbus.in     (7-step flow)     |
|   - Launches local Google Chrome (channel: "chrome")              |
|   - Saves JSON summaries & screenshots to playwright/runners/artifacts/
+-------------------------------------------------------------------+
```

---

## Project Structure

```text
├── apps/
│   └── automation-hub/
│       ├── public/
│       │   ├── index.html              # Dashboard UI: header badges, platform switcher, forms, target chip, console
│       │   ├── app.js                  # Form validation, past-date guard, platform switching, /api/run, /ws client
│       │   └── style.css               # Dark-mode layout, custom select chevrons, toggle switch, terminal colors
│       ├── production-runner.ts        # Alias mapping, CLI arg builders, child_process spawner, artifact reader
│       ├── production-runner.test.ts   # Vitest unit tests for arg builders & runner startup/time-awareness guard
│       ├── run-dispatch.ts             # Platform & date validation (isValidPlatform, resolveRunRequest)
│       ├── run-dispatch.test.ts        # Vitest unit tests for platform & past-date dispatch validation
│       ├── time-utils.test.ts          # Vitest unit tests for date/time parsing and cutoff checks
│       ├── server.ts                   # Express HTTP server (no-store static), /api/status, /api/run, WS /ws
│       ├── package.json                # Workspace package scripts (dev, start, typecheck, build)
│       └── tsconfig.json               # Extends ../../tsconfig.base.json for typechecking
├── playwright/
│   └── runners/
│       ├── bookmyshow.cjs              # Standalone CommonJS Playwright runner for in.bookmyshow.com
│       ├── redbus.cjs                  # Standalone CommonJS Playwright runner for redbus.in
│       ├── time-utils.cjs              # Shared time-awareness helpers (rejects past dates & passed showtimes/departures)
│       └── artifacts/                  # Runtime JSON summaries & screenshots (created at runtime, gitignored)
├── report-screenshots/                 # High-resolution (1440x900) UI & live-flow screenshots for reports
├── tests/
│   └── automation-hub.spec.ts          # Playwright E2E tests (runs isolated server on port 4100)
├── AI_PROJECT_CONTEXT.md               # Comprehensive project context file for AI reports & planning
├── .gitignore                          # Ignores node_modules, dist, test-results, playwright/runners/artifacts/
├── .prettierrc                         # Prettier formatting rules
├── eslint.config.js                    # ESLint flat config for TS + hub frontend JS
├── package.json                        # Root workspace scripts and shared dependencies (express, ws, playwright-core)
├── playwright.config.ts                # Playwright test runner config (Chromium Desktop)
├── pnpm-lock.yaml                      # Locked dependency graph
├── pnpm-workspace.yaml                 # Declares apps/* workspace packages
├── tsconfig.base.json                  # Strict ES2022 / ESNext base TypeScript configuration
├── vitest.config.ts                    # Vitest config (apps/**/*.test.ts in node environment)
└── README.md
```

---

## How Execution Works End-to-End

1. The user starts the hub with `pnpm run dev:hub` and opens `http://localhost:4000`.
2. On page load, `app.js` opens a WebSocket connection to `ws://localhost:4000/ws` (auto-reconnecting every 2 seconds on close).
3. The user chooses **BookMyShow** or **RedBus**, fills or adjusts parameters, toggles **Show Browser Window (Headed Mode)**, and either clicks **Execute Playwright Automation** or presses `Enter` inside a form input/select.
4. `app.js` validates every field in the browser, prompts `window.confirm(...)` to confirm live-site execution, sets the UI into running state, and sends `POST /api/run`.
5. `server.ts` verifies no other job is currently running (`isRunning`), validates the platform via `resolveRunRequest`, broadcasts a `start` event over WebSocket, and immediately returns `{ ok: true, platform, message: "Automation triggered." }`.
6. `production-runner.ts` builds CLI arguments (`buildBookMyShowArgs` or `buildRedBusArgs`) and spawns `node playwright/runners/bookmyshow.cjs` or `node playwright/runners/redbus.cjs`.
7. Every line written to `stdout` / `stderr` by the child script is forwarded in real time to all connected WebSocket clients as `{ type: "log", ... }`.
8. When the child script exits with code `0`, `production-runner.ts` reads the summary JSON from `playwright/runners/artifacts/`, builds a status message, and `server.ts` broadcasts `{ type: "finish", status: "success", result }`. On non-zero exit or spawn error, it broadcasts `{ type: "finish", status: "error", error }`.

---

## Backend Server, API & WebSocket Protocol

Implemented in [apps/automation-hub/server.ts](apps/automation-hub/server.ts), [apps/automation-hub/run-dispatch.ts](apps/automation-hub/run-dispatch.ts), and [apps/automation-hub/production-runner.ts](apps/automation-hub/production-runner.ts).

### Environment Variables
- `PORT` — HTTP & WebSocket port for the Automation Hub (defaults to `4000`).

### HTTP Endpoints

#### `GET /api/status`
Returns server health and whether an automation run is currently in progress:
```json
{ "status": "ok", "running": false }
```

#### `POST /api/run`
Triggers a live automation job.

**Request Body:**
```json
{
  "platform": "bookmyshow",
  "params": {
    "city": "Pune",
    "movieQuery": "Namit Malhotra's Ramayana",
    "theater": "Wakad",
    "date": "Today",
    "maxPrice": 400,
    "ticketCount": 2,
    "payWindowSeconds": 600,
    "email": "guest.booking@gmail.com",
    "mobile": "9820198201",
    "headless": false
  }
}
```

**Responses:**
- `200 OK`: `{ "ok": true, "platform": "bookmyshow", "message": "Automation triggered." }`
- `400 Bad Request`: `{ "error": "Invalid platform. Must be 'bookmyshow' or 'redbus'." }` (from `resolveRunRequest`)
- `409 Conflict`: `{ "error": "Another automation is currently running. Please wait." }` (when `isRunning` is `true`)

### WebSocket Events (`ws://<host>/ws`)

| Event `type` | Payload Fields | Description |
| :--- | :--- | :--- |
| `connected` | `message` | Sent immediately when a client connects |
| `start` | `platform`, `timestamp`, `message` | Sent when an automation run begins |
| `log` | `platform`, `level` (`info` \| `success` \| `warn` \| `error`), `timestamp`, `text` | Streamed line-by-line from runner `stdout`/`stderr` |
| `finish` | `platform`, `status` (`success` \| `error`), `timestamp`, `result` or `error` | Sent when the child runner exits |

---

## Frontend Dashboard (`apps/automation-hub/public`)

- **Platform Switcher (`#tabBMS`, `#tabRedBus`)**: Segmented switcher that toggles the active form (`#formBMS` / `#formRedBus`) and updates `#targetPill` in the panel header between `https://in.bookmyshow.com` and `https://www.redbus.in`. Switcher buttons are disabled while a run is active.
- **Validation Rules (`buildParams()` in `app.js`)**:
  - **Email**: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`
  - **Indian Mobile**: `/^[6-9]\d{9}$/` (10 digits starting with 6–9)
  - **Time-Aware Date Check (`isPastDateInput`)**: Rejects `"Yesterday"` or calendar dates strictly earlier than today.
  - **BookMyShow**: Non-empty city, movie title, theater, date; integer `ticketCount` in `1..20`; numeric `maxPrice >= 50`; integer `payWindowSeconds` in `60..1800`.
  - **RedBus**: Non-empty source and destination that differ case-insensitively; non-empty travel date, passenger name, and gender; integer `age` in `1..120`.
- **Keyboard Shortcut & Controls**: Pressing `Enter` inside any `<input>` or `<select>` within the active form submits the automation (unless `Shift` is held or IME composition is active). Includes a pill toggle switch (`#headedCheckbox`) for keeping Chrome visible.
- **Execution Console**: Displays high-contrast, timestamped color-coded logs (`info`, `success`, `warn`, `error`) and provides a **Clear** button (`#btnClearLogs`). Static assets are served with `Cache-Control: no-store` so browsers never run stale frontend scripts after a server restart.

---

## BookMyShow Live Pipeline (`playwright/runners/bookmyshow.cjs`)

Launches local Google Chrome (`channel: "chrome"`, `slowMo: 250` when headed, `1366x768` viewport, `--disable-blink-features=AutomationControlled`, `--start-maximized`) and injects a red pointer cursor with click-ripple feedback.

### Step-by-Step Behavior
1. **Setup (City Selection):** Navigates to `https://in.bookmyshow.com/explore/home/<city-slug>`. If the city selection modal appears (`input[placeholder*="Search for your city"]`), types the city and picks the matching city entry.
2. **Search (Movie Lookup):** Opens the BookMyShow search bar, types the movie query, strips stop words (`the`, `a`, `an`, `of`, `in`, `on`, `and`, `-`) for keyword fallback, inspects `a[href*="/movies/"]` suggestions, and navigates to the matched movie page.
3. **Navigate (Book Tickets & Date):** Clicks `Book tickets` (selecting `2D` if a format modal appears). If the requested title is an unreleased/upcoming movie without showtimes, handles the `Interested` state or switches to a live showtime listing when Pune/theater is requested. Selects `Today` or `Tomorrow` date tab on the `/buytickets/` page.
4. **Extract Data:** Scrapes theater rows (`.ReactVirtualized__Grid__innerScrollContainer > div`, with fallback to `a[href*="/cinemas/"]`) and available showtime pills (`AM`/`PM`), saving them to `playwright/runners/artifacts/extracted_theaters.json`.
5. **Filter & Select Upcoming Showtime:** Matches theater keywords (expanding `wakad` with PCMC/nearby multiplex keywords `millennium`, `phoenix`, `chinchwad`, `elpro`), filters out showtime pills whose time has already passed or is within 5 minutes of the current local time via `time-utils.cjs`, and clicks the earliest upcoming showtime pill (throwing an error if all showtimes for `Today` have passed).
6. **Seat Selection (Konva Canvas):** Sets the seat quantity range slider, clicks `Select Seats`, waits for `.konvajs-content`, inspects `window.Konva.stages[0].find('Rect')` for available seats (`stroke` `#1FAD3E` / `rgb(31, 173, 62)` and `fill` `#FFFFFF`), finds consecutive adjacent seats in the same row, moves the mouse smoothly, and clicks each seat. Clicks `Pay`, accepts Terms & Conditions (`Accept`) if shown, and clicks `Skip` on the Food & Beverage modal if shown.
7. **Guest Checkout:** Fills `#deemed-email` / email input and `#deemed-mobile-number` / mobile input and clicks `Submit` / `Continue`.
8. **Final Payment Page (Safe Halt):** Extracts visible payment options (`Pay by any UPI App`, `Debit/Credit Card`, `Mobile Wallets`, `Gift Voucher`, `Net Banking`, `Pay Later`, `Redeem Points`), total payable amount, and seat labels; saves `booking_summary.png` and `booking_summary.json`; and keeps Chrome open for `holdSeconds` seconds (default `600` in hub UI, `90` in standalone CLI, clamped to `60`–`1800` by the hub).

### Parameters & CLI Flags

| UI Field | API / Alias Keys | CLI Flag | Default (Hub / CLI) |
| :--- | :--- | :--- | :--- |
| City | `city` | `--city=` | `Pune` |
| Movie Title | `movieQuery`, `movie`, `show` | `--show=` | `Namit Malhotra's Ramayana` |
| Preferred Theater | `theater` | `--theater=` | `Wakad` |
| Show Date | `date` | `--date=` | `Today` |
| Max Ticket Price | `maxPrice` | `--maxPrice=` | `400` |
| Number of Tickets | `ticketCount`, `seats` | `--seats=` | `2` |
| Guest Email | `email` | `--email=` | `guest.booking@gmail.com` |
| Guest Mobile | `mobile`, `phone` | `--mobile=` | `9820198201` |
| Pay-on-page Window | `payWindowSeconds` | `--holdSeconds=` | `600` (Hub) / `90` (CLI) |
| Headed Toggle | `headless` | `--headless` | `false` (`headedCheckbox` checked) |

---

## RedBus Live Pipeline (`playwright/runners/redbus.cjs`)

Launches local Google Chrome (`channel: "chrome"`, `slowMo: 250` when headed, `1366x768` viewport, `--disable-blink-features=AutomationControlled`, `--start-maximized`) and injects a red glowing cursor follower with click ripples.

### Step-by-Step Behavior
1. **Launch & Date Guard:** Validates `--date` via `time-utils.cjs` (exits with code `1` on past/invalid dates) and opens Google Chrome (falling back to bundled Chromium if `chrome` channel is unavailable).
2. **Setup & Route Discovery:** Formats the target date into `DD-MMM-YYYY` (`formatRedBusDateParam`) and navigates directly to `https://www.redbus.in/bus-tickets/<from>-to-<to>?fromCityName=...&toCityName=...&onward=<DD-MMM-YYYY>&doj=<DD-MMM-YYYY>` (confirming `Today`/`Tomorrow` pill if needed).
3. **Time-Aware Bus Selection:** Scans `li[class*="tupleWrapper"]` bus cards, reads operator and `Departs HH:MM` from `aria-label`/card text, skips departed buses via `isEventTimeUpcoming(..., 5)`, and clicks `button[class*="viewSeatsBtn"]` (`View seats`) on the first upcoming bus (throwing an error if all buses for `Today` have departed).
4. **Overlay Dismissal & Seat Selection:** Waits for `#seat-canvas-wrapper`, closes the `"Login to get exciting offers"` bottom-sheet overlay if present (`[class*="bottomSheetOverlay"] button[aria-label="Close"]`), matches any requested seat IDs first, and clicks available unselected berths (`[role="button"][aria-label*="availability available"][aria-pressed="false"]`).
5. **Boarding & Dropping Points:** Clicks `Select boarding & dropping points`, matches `input[name^="bp_"]` (default `Wageshwar` or first) and `input[name^="dp_"]` (default `Chhatrapati Square`, Nagpur fallbacks, or first), captures the point label, and clicks the visible `+ label` / `bpdp` row.
6. **Passenger Details, Add-On Opt-Outs & Checkout:** Fills phone (`input[name="Phone"]`), email, Passenger 1 (and Passenger 2 if 2+ seats) Name/Age/Gender, clicks all `/Don['’]t add/i` opt-outs (Free Cancellation, Trip Guarantee, Travel Insurance), and clicks `Continue booking` (or `Proceed to pay`).
7. **Payment Gateway Staging (Safe Halt):** Waits for `https://www.redbus.in/paymentDetails`, scrapes the live payable total, writes `artifacts/redbus_booking_summary.json` and `artifacts/redbus_payment_summary.png`, and keeps Chrome open for **90 seconds** in headed mode so you can review and complete payment manually.

### Parameters & CLI Flags

| UI Field | API / Alias Keys | CLI Flag | Default |
| :--- | :--- | :--- | :--- |
| From (Source) | `source`, `from` | `--from=` | `Pune` |
| To (Destination) | `destination`, `to` | `--to=` | `Nagpur` |
| Journey Date | `travelDate`, `date` | `--date=` | `Tomorrow` |
| Passenger Name | `passengerName`, `name` | `--name=` | `Rahul Sharma` |
| Age | `age` | `--age=` | `28` |
| Gender | `gender` | `--gender=` | `Male` |
| Email Address | `email` | `--email=` | `rahul.booking@gmail.com` |
| Phone Number | `phone` | `--phone=` / `--mobile=` | `9820198201` |
| Boarding Point *(runner/API)* | `boarding` | `--boarding=` | `Wageshwar` |
| Dropping Point *(runner/API)* | `dropping` | `--dropping=` | `Chhatrapati Square` |
| State *(runner/API)* | `state` | `--state=` | `Maharashtra` |
| Operator Filter *(CLI only)* | — | `--operator=` | `""` (any) |
| Seats *(runner/API)* | `seats` (string or `string[]`) | `--seats=` | Auto first 2 available (omitted unless passed) |
| Headed Toggle | `headless` | `--headless` | `false` (`headedCheckbox` checked) |
| Interactive Terminal *(CLI only)* | — | `--interactive` / `-i` | `false` |

---

## Generated Runtime Artifacts

All outputs generated by the runners are stored in `playwright/runners/artifacts/` (automatically created and ignored by Git):

| File | Producer | Contents |
| :--- | :--- | :--- |
| `booking_summary.json` | `bookmyshow.cjs` | Timestamp, `dateChecked`, `timeCheckedAt`, city, movie, showtime, seats, payable total, payment options, guest contact, final URL, checkout status |
| `booking_summary.png` | `bookmyshow.cjs` | Screenshot of the BookMyShow final payment page |
| `extracted_theaters.json` | `bookmyshow.cjs` | Scraped list of theaters and showtime pills for the selected movie/date |
| `error_state.png` | `bookmyshow.cjs` | Screenshot captured on unexpected runtime failure |
| `redbus_booking_summary.json` | `redbus.cjs` | Session ID, timestamp, `dateChecked`, `timeCheckedAt`, bus operator, `departureTime`, route, boarding/dropping points, seats, passenger details, live fare, final URL, status |
| `redbus_payment_summary.png` | `redbus.cjs` | Screenshot of the RedBus live `/paymentDetails` page |
| `redbus_error_state.png` | `redbus.cjs` | Screenshot captured on unexpected runtime failure |

---

## Prerequisites & Setup

- **Node.js** `>= 20`
- **pnpm** (declared `packageManager`/workspace setup with `pnpm-workspace.yaml`)
- **Google Chrome** installed on the machine
- Playwright browser binaries (for running E2E tests): `pnpm exec playwright install chromium`

Install dependencies from the repository root:

```bash
pnpm install
```

---

## Running the Application & Direct CLI

### Start the Automation Hub Web App
```bash
pnpm run dev:hub
```
Then open **[http://localhost:4000](http://localhost:4000)**.

*(In `apps/automation-hub`, you can also run `pnpm --filter automation-hub start`.)*

### Run Live Scripts Directly via CLI
```bash
# BookMyShow
node playwright/runners/bookmyshow.cjs --city=Pune --show="Namit Malhotra's Ramayana" --theater=Wakad --date=Today --maxPrice=400 --seats=2 --holdSeconds=600

# RedBus (non-interactive)
node playwright/runners/redbus.cjs --from=Pune --to=Nagpur --date=Tomorrow --name="Rahul Sharma" --age=28 --gender=Male --phone=9820198201 --email=rahul.booking@gmail.com

# RedBus (interactive terminal prompts)
node playwright/runners/redbus.cjs --interactive
```

---

## Screenshots & Visual Walkthrough

High-resolution (`1440×900`) screenshots of the dashboard and live booking stages are stored in [`report-screenshots/`](report-screenshots/):

| Screen | Preview | File |
| :--- | :--- | :--- |
| Hub Dashboard (BookMyShow) | Cleaned two-column layout with target chip & WebSocket console | [`01_hub_bookmyshow.png`](report-screenshots/01_hub_bookmyshow.png) |
| Hub Dashboard (RedBus) | RedBus form configuration & live target URL | [`02_hub_redbus.png`](report-screenshots/02_hub_redbus.png) |
| Client-Side Validation | Validation error feedback in Execution Console | [`03_hub_validation_console.png`](report-screenshots/03_hub_validation_console.png) |
| RedBus Route Search | Live bus list for `Pune → Nagpur` | [`04_redbus_bus_list.png`](report-screenshots/04_redbus_bus_list.png) |
| RedBus Seat Selection | Sleeper deck with 2 berths selected | [`05_redbus_seat_selection.png`](report-screenshots/05_redbus_seat_selection.png) |
| RedBus Boarding & Dropping | Boarding & dropping point selection screen | [`06_redbus_boarding_dropping.png`](report-screenshots/06_redbus_boarding_dropping.png) |
| RedBus Passenger & Opt-Outs | Passenger details & add-on opt-out (`Don't add Travel Insurance`) | [`07_redbus_passenger_details.png`](report-screenshots/07_redbus_passenger_details.png) |
| RedBus Payment Gateway | Final checkout screen (`/paymentDetails`) paused for manual payment | [`08_redbus_payment_page.png`](report-screenshots/08_redbus_payment_page.png) |
| BookMyShow Movies (Pune) | Live movie discovery page | [`09_bookmyshow_movies_pune.png`](report-screenshots/09_bookmyshow_movies_pune.png) |
| BookMyShow Showtimes | Multiplex & showtime selection screen | [`10_bookmyshow_showtimes.png`](report-screenshots/10_bookmyshow_showtimes.png) |
| BookMyShow Seat Layout | Konva canvas cinema seat grid | [`11_bookmyshow_seat_layout.png`](report-screenshots/11_bookmyshow_seat_layout.png) |

---

## Testing & Code Quality

| Command | Scope & Details |
| :--- | :--- |
| `pnpm typecheck` | Runs `tsc --noEmit` across workspace packages (`apps/automation-hub`) |
| `pnpm build` | Runs `pnpm -r build` (type-checks `apps/automation-hub`) |
| `pnpm lint` | Runs ESLint across TypeScript files and `apps/automation-hub/public/**/*.js` |
| `pnpm test:unit` | Runs Vitest across 3 files (14 tests): `time-utils.test.ts`, `run-dispatch.test.ts`, and `production-runner.test.ts` |
| `pnpm test:e2e` | Spawns an isolated Automation Hub server on port `4100` and runs 5 Playwright E2E tests in `tests/automation-hub.spec.ts` |
| `pnpm test` | Runs `pnpm test:unit && pnpm test:e2e` |
| `pnpm format` | Formats repository files using `.prettierrc` |

---

## Troubleshooting & Operational Notes

- **Port `4000` already in use (`EADDRINUSE`):** Another Automation Hub instance is already listening on port `4000`. Open `http://localhost:4000` directly, stop the existing Node process, or start with a custom `PORT` environment variable.
- **Google Chrome not found:** Both runners default to `channel: "chrome"`. Ensure Google Chrome is installed; `redbus.cjs` falls back to Playwright's bundled Chromium if Chrome launch throws.
- **Live Website Selectors & Anti-Bot Checks:** Because `bookmyshow.cjs` and `redbus.cjs` automate real production websites (`in.bookmyshow.com` and `redbus.in`), third-party DOM updates, sold-out shows/buses, or anti-bot/CAPTCHA challenges may require manual intervention in the headed Chrome window.
- **Single Concurrent Run:** The Automation Hub allows one active booking run at a time (`409 Conflict` if another request arrives while running) to avoid conflicting browser sessions and artifact overwrites.
