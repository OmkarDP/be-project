# AI Project Context — Agentic Booking (Live Multi-Platform Browser Automation Hub)

> **Purpose of This File:** This document gives AI assistants and LLMs complete, accurate, implementation-level context about this codebase so you can write technical/academic project reports, architecture summaries, documentation, or implementation plans for new features without scanning every file from scratch.

---

## 1. Project Identity & High-Level Overview

- **Project Name:** `agentic-booking` (BE Project — Live Multi-Platform Browser Automation Hub)
- **Repository:** `https://github.com/OmkarDP/be-project.git` (`main` branch)
- **Core Objective:** Provide a centralized, form-driven web dashboard (`http://localhost:4000`) that automates multi-step ticket booking journeys in real **Google Chrome** on live Indian booking portals:
  1. **BookMyShow** (`https://in.bookmyshow.com`) — cinema/movie ticket booking
  2. **RedBus** (`https://www.redbus.in`) — intercity bus ticket booking
- **Design Philosophy (Human-in-the-Loop Safety):** The automation performs navigation, search, show/bus discovery, seat/berth selection, boarding/dropping point selection, cost-saving add-on opt-outs, and guest/passenger form filling, then **halts cleanly on the live payment gateway page** and keeps Chrome open so the human user reviews the booking, handles any OTP/CAPTCHA/verification, and completes payment manually. No payment credentials are stored or submitted automatically.
- **Project History / Current State:** Earlier development included local mock apps (`mock-bookmyshow`, `mock-redbus`, `mock-irctc`), shared mock packages, and a Mock/Production mode toggle. All mock apps, mock packages, mock helpers, and the mode selector have been removed. The repository is now streamlined as a **production-only automation hub**.

---

## 2. Technology Stack & Exact Dependencies

- **Runtime & Package Manager:** Node.js `>= 20`, `pnpm` (`pnpm-workspace.yaml` with `apps/*`)
- **Backend Server (`apps/automation-hub`):**
  - `express` (`^5.3.0`) + `cors` (`^2.8.6`)
  - `ws` (`^8.22.0`) for real-time WebSocket log streaming
  - `tsx` (`^4.23.15`) to run TypeScript directly (`server.ts`)
- **Frontend UI (`apps/automation-hub/public`):**
  - Vanilla HTML5, CSS3 (dark glassmorphic theme, CSS grid/flexbox, `Plus Jakarta Sans` + `JetBrains Mono` Google Fonts), and browser ES6+ JavaScript (`fetch`, `WebSocket`, DOM APIs) — zero frontend build step required.
- **Browser Automation (`playwright/runners`):**
  - `playwright-core` (`1.65.2`) driving locally installed Google Chrome (`channel: "chrome"`, with bundled Chromium fallback in RedBus runner).
- **Testing, Typechecking & Linting:**
  - `vitest` (`^2.1.4`) — unit tests (`apps/**/*.test.ts`, Node environment)
  - `@playwright/test` (`^1.49.0`) — E2E tests (`tests/automation-hub.spec.ts`)
  - `typescript` (`^5.6.3`) with `strict: true` and `noUncheckedIndexedAccess: true` (`tsconfig.base.json`)
  - `eslint` (`^9.15.0`) + `typescript-eslint` (`^8.15.0`) + `prettier` (`^3.3.3`)

---

## 3. Complete Repository File Map

```text
├── apps/
│   └── automation-hub/                 # Main workspace package ("automation-hub")
│       ├── public/
│       │   ├── index.html              # Dashboard UI: header badges, platform tabs, BMS & RedBus forms, Target Site pill, headed toggle, Execute button, live terminal
│       │   ├── app.js                  # Platform switching, client validation, confirmation prompt, POST /api/run, /ws WebSocket client, terminal logging
│       │   └── style.css               # Dark theme styling, layout grid (520px form panel + 1fr terminal), responsive breakpoint at 1080px
│       ├── production-runner.ts        # Exports buildRedBusArgs, buildBookMyShowArgs, runRedBusProduction, runBookMyShowProduction
│       ├── production-runner.test.ts   # 4 Vitest unit tests covering arg defaults, UI alias mapping, seat arrays, holdSeconds clamping
│       ├── run-dispatch.ts             # Exports Platform, isValidPlatform, resolveRunRequest
│       ├── run-dispatch.test.ts        # 4 Vitest unit tests covering valid/invalid platform dispatch
│       ├── server.ts                   # Express + http.Server + WebSocketServer (/ws), /api/status, /api/run, single-job isRunning lock
│       ├── package.json                # Scripts: dev, start, typecheck, build
│       └── tsconfig.json               # Extends ../../tsconfig.base.json
├── playwright/
│   └── runners/
│       ├── bookmyshow.cjs              # CommonJS Playwright script automating https://in.bookmyshow.com (time-aware showtime filtering)
│       ├── redbus.cjs                  # CommonJS Playwright script automating https://www.redbus.in (time-aware bus departure filtering)
│       ├── time-utils.cjs              # Shared time-awareness helpers (parseTargetDate, parseTimeMinutes, isEventTimeUpcoming, findFirstUpcomingIndex)
│       └── artifacts/                  # Runtime-generated JSON & PNG outputs (gitignored)
├── tests/
│   └── automation-hub.spec.ts          # 5 Playwright E2E tests against live http://localhost:4000
├── .gitignore                          # Ignores node_modules/, dist/, .playwright/, playwright-report/, test-results/, playwright/runners/artifacts/, *.log, .env
├── .prettierrc                         # 2-space indent, double quotes, semicolons, printWidth 100
├── eslint.config.js                    # Lints TS + apps/automation-hub/public/**/*.js; ignores dist, node_modules, playwright/runners/**
├── package.json                        # Root scripts: dev, dev:hub, build, test, test:unit, test:e2e, lint, typecheck, format
├── playwright.config.ts                # Launches pnpm run dev:hub on :4000 via webServer and runs ./tests on Desktop Chrome
├── pnpm-workspace.yaml                 # Workspace globs: apps/*
├── tsconfig.base.json                  # Strict TS base config (ES2022, ESNext, Bundler resolution)
├── vitest.config.ts                    # Includes apps/**/*.test.ts in node environment
├── README.md                           # Detailed user & developer documentation
└── AI_PROJECT_CONTEXT.md               # This AI context file
```

---

## 4. End-to-End Architecture & Control Flow

1. **Server Startup:** `pnpm run dev:hub` runs `tsx apps/automation-hub/server.ts`, listening on `process.env.PORT || 4000` and serving static assets from `apps/automation-hub/public/`.
2. **WebSocket Connection:** Loading `http://localhost:4000` triggers `initWebSocket()` in `app.js`, opening `ws://localhost:4000/ws`. The server sends `{ type: "connected", message: "Connected to Automation Hub live runner." }`. On disconnect, the client retries every `2000ms`.
3. **Form Validation & Submission (`app.js`):**
   - Users select **BookMyShow** or **RedBus** via `#tabBMS` / `#tabRedBus`.
   - Clicking `#btnExecute` or pressing `Enter` on an `<input>`/`<select>` inside the active form calls `triggerAutomation()`.
   - `buildParams()` runs strict client-side validation (details in Section 5) and prints any validation errors into `#terminalBody`.
   - If valid, `window.confirm(...)` asks the user to confirm live-site execution.
   - On confirmation, `app.js` sets `isRunning = true` (disabling the Execute button and platform tabs) and sends `POST /api/run` with `{ platform, params }`.
4. **Server Dispatch (`server.ts` & `run-dispatch.ts`):**
   - Rejects with `409 Conflict` if `isRunning` is already `true`.
   - Calls `resolveRunRequest({ platform })` — returns `{ error, status: 400 }` if `platform` is not `"bookmyshow"` or `"redbus"`.
   - Sets `isRunning = true`, broadcasts `{ type: "start", platform, timestamp, message }`, and immediately returns HTTP `200` `{ ok: true, platform, message: "Automation triggered." }`.
5. **Runner Execution (`production-runner.ts`):**
   - Converts UI parameters into CLI flags using `buildBookMyShowArgs()` or `buildRedBusArgs()`.
   - Spawns `process.execPath` (`node`) on `playwright/runners/bookmyshow.cjs` or `playwright/runners/redbus.cjs` with `cwd` set to `playwright/runners/` and `FORCE_COLOR: "0"`.
   - Streams every non-empty line of `stdout` (`level: "info"`) and `stderr` (`level: "error"`) to the console and all WebSocket clients via `{ type: "log", ... }`.
   - On exit code `0`, reads the summary JSON from `playwright/runners/artifacts/` (`booking_summary.json` or `redbus_booking_summary.json`) and broadcasts `{ type: "finish", status: "success", result }`. On error/non-zero exit, broadcasts `{ type: "finish", status: "error", error }`. `finally` resets `isRunning = false`.

---

## 5. Module-by-Module Technical Specification

### 5.1 Backend API & Validation
- **`GET /api/status`** → `200 { status: "ok", running: boolean }`
- **`POST /api/run`** → Body `{ platform: "bookmyshow" | "redbus", params: object }`
  - `200 { ok: true, platform, message: "Automation triggered." }`
  - `400 { error: "Invalid platform. Must be 'bookmyshow' or 'redbus'." }`
  - `409 { error: "Another automation is currently running. Please wait." }`
- **WebSocket `/ws` Events:**
  - `connected`: `{ type: "connected", message }`
  - `start`: `{ type: "start", platform, timestamp, message }`
  - `log`: `{ type: "log", platform, level, timestamp, text }`
  - `finish`: `{ type: "finish", platform, status: "success" | "error", timestamp, result?, error? }`

### 5.2 Frontend Client Validation (`apps/automation-hub/public/app.js`)
- **Email regex:** `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`
- **Indian mobile regex:** `/^[6-9]\d{9}$/`
- **BookMyShow required checks:** `city` (non-empty), `movieQuery` (non-empty), `theater` (non-empty), `date` (non-empty), `ticketCount` (integer `1..20`), `maxPrice` (finite `>= 50`), `email`, `mobile`, `payWindowSeconds` (integer `60..1800`).
- **RedBus required checks:** `source` (non-empty), `destination` (non-empty, case-insensitively different from `source`), `travelDate` (non-empty), `passengerName` (non-empty), `age` (integer `1..120`), `gender` (non-empty), `email`, `phone`.
- **Headed option:** `#headedCheckbox` (checked by default) sets `params.headless = !headedCheckbox.checked`.

### 5.3 BookMyShow Live Runner (`playwright/runners/bookmyshow.cjs`)
- **Browser Config:** `chromium.launch({ channel: 'chrome', headless, slowMo: headless ? 0 : 250, args: ['--disable-blink-features=AutomationControlled', '--start-maximized', '--no-sandbox', '--disable-infobars'] })`, `1366x768` viewport, Chrome 126 Windows User-Agent.
- **Visual Feedback:** Injects a 20px glowing red cursor (`#playwright-mouse-pointer`) and animated click ripples via `page.addInitScript`.
- **8-Step Pipeline:**
  1. **City Setup:** Navigates to `https://in.bookmyshow.com/explore/home/<citySlug>`; handles city selection modal if shown.
  2. **Movie Search:** Opens search bar, fills `config.show`, strips stop words (`the`, `a`, `an`, `of`, `in`, `on`, `and`, `-`) for keyword matching on `a[href*="/movies/"]` links, navigates to matched movie page.
  3. **Showtimes Navigation & Date Selection:** Clicks `Book tickets` and `2D` format modal if present. If the movie is an unreleased/upcoming title without active showtimes, clicks `Interested` if available and either saves an advance reservation summary or (for Pune/theater runs) switches to an active Pune theatrical listing; selects `Today` (tab `0`) or `Tomorrow` (tab `1`).
  4. **Theater Extraction:** Scrapes virtualized rows (`.ReactVirtualized__Grid__innerScrollContainer > div`, fallback `a[href*="/cinemas/"]`) and writes `artifacts/extracted_theaters.json`.
  5. **Theater Filtering:** Matches `config.theater` keywords (automatically expanding `"wakad"` to include `millennium`, `phoenix`, `chinchwad`, `elpro`) and clicks the matching showtime pill (or first available pill).
  6. **Konva Canvas Seat Selection:** Adjusts seat count `<input type="range">`, clicks `Select Seats`, waits for `.konvajs-content`, queries `window.Konva.stages[0].find('Rect')` for available green-stroked (`#1FAD3E` / `rgb(31, 173, 62)`), white-filled (`#FFFFFF`) seat rects (~22px width), groups by row (`|dy| <= 4`), searches for consecutive seats (`|dx - 28| <= 6`), moves cursor and clicks each seat, then clicks `Pay`, accepts Terms & Conditions (`Accept`), and skips Food & Beverage (`Skip`).
  7. **Guest Checkout:** Fills `#deemed-email` / email and `#deemed-mobile-number` / mobile inputs and submits.
  8. **Final Payment Halt:** Scrapes visible payment methods and payable total from DOM, saves `artifacts/booking_summary.png` + `artifacts/booking_summary.json`, and waits `holdSeconds * 1000` ms (`600s` default from Hub UI, clamped `60`–`1800`; `90s` default in standalone CLI) before closing Chrome. On error, saves `artifacts/error_state.png`.
- **CLI Flags & Hub Defaults:**
  - `--city=Pune`, `--show="Namit Malhotra's Ramayana"`, `--theater=Wakad`, `--date=Today`, `--maxPrice=400`, `--seats=2`, `--email=guest.booking@gmail.com`, `--mobile=9820198201`, `--holdSeconds=600` (Hub) / `90` (CLI), `--headless`.

### 5.4 RedBus Live Runner (`playwright/runners/redbus.cjs`)
- **Browser Config:** `chromium.launch({ channel: 'chrome', headless, slowMo: headless ? 0 : 300, ... })` with fallback to default `chromium.launch` if Chrome channel fails; injects a 22px glowing red cursor + click ripples and `glideMouseTo(page, locator)` helper (`12` steps).
- **7-Step Pipeline:**
  1. **Launch:** Opens Chrome with stealth args.
  2. **Route Discovery:** Navigates to `https://www.redbus.in/bus-tickets/<from>-to-<to>` (fallback `https://www.redbus.in/`), clicks `Tomorrow` pill if `--date=Tomorrow`.
  3. **View Seats:** Locates primary bus `View seats` button and opens the sleeper/seater deck.
  4. **Berth Selection:** Targets `span[aria-label*="availability available"], span[class*="sleeper"]:has-text("₹")` (excluding `Sold`) and clicks up to `min(seats.length || 2, 4)` berths.
  5. **Boarding & Dropping Points:** Clicks `"Select boarding & dropping points"`, matches `input[name^="bp_"]` against `config.boarding` (default `Wageshwar`, fallback first radio) and `input[name^="dp_"]` against `config.dropping` (default `Chhatrapati Square`, with Nagpur fallbacks `chinchbhavan`, `chhatrapati`, `samruddhi`, `pride`, `ganeshpeth`, then first radio), clicking the right-hand radio circle via physical mouse coordinates and verifying `:checked`.
  6. **Passenger Info & Lowest-Fare Opt-Outs:** Clicks `"Fill passenger details"` (or `Passenger Info` tab), enters phone (`+91` / phone input) and email, expands `Passenger 1` (and `Passenger 2` if 2+ seats) to fill name, age, gender, and explicitly selects `"Don't add Free Cancellation"`, `"Don't add Trip Guarantee"`, and `"Don't add Travel Insurance"` before clicking `"Proceed to pay"`.
  7. **Payment Gateway Halt:** Extracts payable amount text from the live checkout DOM and `page.url()`, writes `artifacts/redbus_booking_summary.json`, and keeps Chrome open for **90 seconds** in headed mode.
- **CLI Flags & Alias Mapping (`buildRedBusArgs`):**
  - `--from` (`source` | `from`, default `Pune`), `--to` (`destination` | `to`, default `Nagpur`), `--date` (`travelDate` | `date`, default `Tomorrow`), `--boarding` (default `Wageshwar`), `--dropping` (default `Chhatrapati Square`), `--phone` (`phone`, default `9820198201`), `--email` (default `rahul.booking@gmail.com`), `--state` (default `Maharashtra`), `--name` (`passengerName` | `name`, default `Rahul Sharma`), `--age` (default `28`), `--gender` (default `Male`), optional `--seats` (`string` or `string[]`), `--headless`, and standalone CLI `--interactive` / `-i`.

---

## 6. Testing & Verification Coverage

- **Unit Tests (`pnpm test:unit` via Vitest):**
  - `apps/automation-hub/run-dispatch.test.ts` (5 tests): `isValidPlatform` acceptance/rejection; `resolveRunRequest` returning `{ platform }` without env flags and `400` on invalid/missing platform or past/invalid dates.
  - `apps/automation-hub/production-runner.test.ts` (4 tests): `buildRedBusArgs` and `buildBookMyShowArgs` default values, UI alias mapping, `seats` array formatting, `payWindowSeconds` clamping (`60`–`1800`), and `--headless` flag handling.
  - `apps/automation-hub/time-utils.test.ts` (4 tests): relative/ISO date parsing, 12h/24h time parsing, past-date and 5-minute lead-time cutoff checks, and earliest upcoming event selection.
- **E2E Tests (`pnpm test:e2e` via Playwright):**
  - `tests/automation-hub.spec.ts` (5 tests) auto-starts `pnpm run dev:hub` (`http://localhost:4000/api/status`) and verifies:
    1. Production-only UI renders with WebSocket connection and zero mock/production mode selector elements.
    2. Switching between BookMyShow and RedBus updates active forms, `#targetPill`, and production defaults.
    3. Client-side validation catches invalid email/mobile and identical source/destination cities.
    4. Dismissing the `window.confirm` dialog aborts submission cleanly and `#btnClearLogs` resets logs.
    5. `GET /api/status` returns `200` and `POST /api/run` rejects invalid platform with `400`.
  - *Note:* Automated E2E tests intentionally do **not** trigger live runs against `in.bookmyshow.com` or `redbus.in` to avoid external site side effects, CAPTCHAs, and flaky third-party network dependencies.
- **Static Checks:** `pnpm typecheck`, `pnpm build` (`tsc --noEmit`), and `pnpm lint` (`eslint .`).

---

## 7. Known Limitations, Edge Cases & Technical Debt (Important for Reports & Planning)

1. **Third-Party DOM Fragility:** Both `bookmyshow.cjs` and `redbus.cjs` depend on live website CSS classes and DOM structures (e.g., `.ReactVirtualized__Grid__innerScrollContainer`, `window.Konva.stages[0]`, `input[name^="bp_"]`, `"Don't add Free Cancellation"`). Website redesigns or A/B tests can break selectors.
2. **Anti-Bot / CAPTCHA / Login Gates:** Real sites may present Cloudflare/bot challenges or mandatory OTP login depending on IP reputation, rate limits, or session cookies; manual user intervention in headed Chrome is required.
3. **Unexposed RedBus Runner Parameters in UI:** `production-runner.ts` and `redbus.cjs` accept `boarding`, `dropping`, `state`, and `seats`, and `bookmyshow.cjs` accepts `--holdSeconds`, whereas the RedBus HTML form currently exposes only `source`, `destination`, `travelDate`, `passengerName`, `age`, `gender`, `email`, and `phone` (the rest fall back to defaults).
4. **Hardcoded Fallbacks in Runners:**
   - `bookmyshow.cjs` includes a Pune fallback movie URL (`Pehla Pyaar Doosri Baar`) when an unreleased movie has no active showtimes, and fallback Konva coordinates `(489, 95)` / `(517, 95)` if canvas seat detection returns empty.
   - `redbus.cjs` fills a hardcoded Passenger 2 (`Priya Sharma`, `26`, `Female`) whenever a `Passenger 2` accordion appears (2+ seats).
   - `bookmyshow.cjs` reads `maxPrice` in logs/CLI, though showtime pill selection currently filters primarily by theater keyword and picks the first pill in the matched theater row rather than parsing per-pill tier pricing before clicking.
5. **Single Global Concurrency Lock & No Cancellation:** `server.ts` uses an in-memory `isRunning` boolean; there is no job queue, job ID lookup endpoint, or UI Stop/Cancel button to `SIGKILL` a running child process.
6. **Natural Language Layer Not Yet Implemented:** Users currently fill structured forms manually; an LLM/NLP intent & entity extraction pipeline is planned as the next phase.

---

## 8. Extension & Roadmap Guide (For AI Planning)

- **Adding NLP / Conversational Prompt Execution:**
  - Add an NLP endpoint (e.g., `POST /api/parse-intent` or `POST /api/chat`) that classifies intent (`bookmyshow` vs. `redbus`) and extracts structured JSON matching `BookMyShowProductionParams` / `RedBusProductionParams` in `apps/automation-hub/production-runner.ts`, then either pre-fills the UI form or dispatches to `POST /api/run`.
- **Adding a New Booking Platform (e.g., IRCTC):**
  1. Create `playwright/runners/<platform>.cjs` with CLI flags and artifact output in `playwright/runners/artifacts/`.
  2. Add the platform literal to `Platform` and `isValidPlatform` in `apps/automation-hub/run-dispatch.ts`.
  3. Add arg builder + runner function in `apps/automation-hub/production-runner.ts` and branch in `apps/automation-hub/server.ts`.
  4. Add the platform tab, form, target URL, and client validation in `apps/automation-hub/public/index.html` and `app.js`.
  5. Add unit tests in `run-dispatch.test.ts` / `production-runner.test.ts` and E2E assertions in `tests/automation-hub.spec.ts`.
- **Adding Job Cancellation / Multi-Passenger Support:**
  - Track the active `ChildProcess` handle in `server.ts` / `production-runner.ts` with a `POST /api/stop` endpoint; extend RedBus UI form to accept `boarding`, `dropping`, `seats`, and an array of passengers.
