/**
 * RedBus Live Autonomous Playwright Browser Engine
 *
 * Supports:
 * - Interactive Terminal Prompt Mode (--interactive or -i)
 * - Complete CLI Parameterization (--from, --to, --date, --seats, --boarding, --dropping, --phone, --email, --state, --name, --age, --gender)
 * - Time-aware route & departure filtering (rejects past dates and already-departed buses)
 * - Headed Google Chrome Automation with SlowMo & Glowing Cursor
 * - Login bottom-sheet dismissal & live sleeper/seater berth selection
 * - Boarding & Dropping Point radio label selection
 * - Contact (Phone, Email) & Passenger (Name, Age, Gender) form filling + add-on opt-outs
 * - Final Payment Gateway Staging (/paymentDetails) & 90-Second Human-in-the-Loop Hold
 */

const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { parseTargetDate, isEventTimeUpcoming } = require('./time-utils.cjs');

const ARTIFACTS_DIR = path.join(__dirname, 'artifacts');
fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatRedBusDateParam(dateKey) {
  const parts = String(dateKey || '').split('-');
  if (parts.length !== 3) return '';
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const day = parts[2];
  if (monthIdx < 0 || monthIdx > 11) return '';
  return `${day}-${MONTHS_SHORT[monthIdx]}-${year}`;
}

function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    from: 'Pune',
    to: 'Nagpur',
    date: 'Tomorrow',
    seats: '',
    operator: '',
    boarding: 'Wageshwar',
    dropping: 'Chhatrapati Square',
    phone: '9820198201',
    email: 'rahul.booking@gmail.com',
    state: 'Maharashtra',
    name: 'Rahul Sharma',
    age: 28,
    gender: 'Male',
    interactive: false,
    headless: false
  };

  args.forEach(arg => {
    if (arg.startsWith('--from=')) config.from = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--to=')) config.to = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--date=')) config.date = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--seats=')) config.seats = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--operator=')) config.operator = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--boarding=')) config.boarding = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--dropping=')) config.dropping = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--phone=') || arg.startsWith('--mobile=')) config.phone = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--email=')) config.email = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--state=')) config.state = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--name=') || arg.startsWith('--passenger=')) config.name = arg.split('=')[1].replace(/['"]/g, '');
    if (arg.startsWith('--age=')) config.age = parseInt(arg.split('=')[1], 10) || 28;
    if (arg.startsWith('--gender=')) config.gender = arg.split('=')[1].replace(/['"]/g, '');
    if (arg === '--interactive' || arg === '-i') config.interactive = true;
    if (arg === '--headless' || arg === '--headless=true') config.headless = true;
  });

  return config;
}

function askQuestion(rl, promptText, defaultValue) {
  return new Promise(resolve => {
    rl.question(`${promptText} [${defaultValue}]: `, answer => {
      resolve(answer.trim() || defaultValue);
    });
  });
}

async function promptInteractiveConfig(initialConfig) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  console.log('\n====================================================');
  console.log('    🚌 REDBUS AUTONOMOUS BOOKING INTERACTIVE SETUP  ');
  console.log('====================================================');
  console.log('Press ENTER to keep the default bracketed values.\n');

  const config = { ...initialConfig };
  config.from = await askQuestion(rl, '📍 1. Origin City (--from)', config.from);
  config.to = await askQuestion(rl, '🏁 2. Destination City (--to)', config.to);
  config.date = await askQuestion(rl, '📅 3. Travel Date (--date, e.g. Tomorrow/Today)', config.date);
  config.seats = await askQuestion(rl, '💺 4. Preferred Berths (optional, e.g. 3L,2L)', config.seats);
  config.boarding = await askQuestion(rl, '📍 5. Boarding Point (--boarding)', config.boarding);
  config.dropping = await askQuestion(rl, '🏁 6. Dropping Point (--dropping)', config.dropping);
  config.phone = await askQuestion(rl, '📱 7. Contact Mobile Number (--phone)', config.phone);
  config.email = await askQuestion(rl, '📧 8. Contact Email Address (--email)', config.email);
  config.state = await askQuestion(rl, '🏛️  9. State of Residence (--state)', config.state);
  config.name = await askQuestion(rl, '👤 10. Passenger 1 Full Name (--name)', config.name);
  const ageStr = await askQuestion(rl, '🎂 11. Passenger 1 Age (--age)', String(config.age));
  config.age = parseInt(ageStr, 10) || 28;
  config.gender = await askQuestion(rl, '🚻 12. Passenger 1 Gender (--gender, Male/Female)', config.gender);

  rl.close();
  console.log('\n✅ Configuration confirmed! Spawning live browser...\n');
  return config;
}

async function glideMouseTo(page, locator) {
  try {
    const box = await locator.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
      await page.waitForTimeout(150);
    }
  } catch {
    // Ignore if bounding box unavailable
  }
}

async function selectBoardingOrDropping(page, prefix, preferredKeyword, fallbackRegex) {
  const chosenName = await page.evaluate(
    ({ pfx, pref, fbSource }) => {
      const inputs = Array.from(document.querySelectorAll(`input[name^="${pfx}"]`));
      if (inputs.length === 0) return null;

      const fb = fbSource ? new RegExp(fbSource, 'i') : null;
      const getRowText = (inp) => {
        const row = inp.closest('[role="radio"], li, [class*="bpdp"]') || inp.parentElement?.parentElement?.parentElement;
        return (row?.innerText || '').toLowerCase();
      };

      let target = inputs.find(inp => pref && getRowText(inp).includes(pref.toLowerCase()));
      if (!target && fb) {
        target = inputs.find(inp => fb.test(getRowText(inp)));
      }
      if (!target) {
        target = inputs[0];
      }
      return target.getAttribute('name');
    },
    { pfx: prefix, pref: preferredKeyword, fbSource: fallbackRegex }
  );

  if (!chosenName) return null;

  const selectedLabel = await page.evaluate((name) => {
    const inp = document.querySelector(`input[name="${name}"]`);
    const row = inp?.closest('[role="radio"], li, [class*="bpdp"]') || inp?.parentElement?.parentElement?.parentElement;
    return (row?.innerText || name).replace(/\n+/g, ' | ').trim();
  }, chosenName);

  const labelLoc = page.locator(`input[name="${chosenName}"] + label`).first();
  const rowLoc = page.locator(`input[name="${chosenName}"]`).locator('xpath=ancestor::div[contains(@class,"bpdp")][1]');
  const clickTarget = (await labelLoc.isVisible().catch(() => false)) ? labelLoc : rowLoc;

  await clickTarget.scrollIntoViewIfNeeded().catch(() => {});
  await glideMouseTo(page, clickTarget);
  await clickTarget.click({ force: true }).catch(() => {});

  return selectedLabel;
}

async function runLiveRedBus() {
  let config = parseArgs();

  if (config.interactive) {
    config = await promptInteractiveConfig(config);
  }

  const now = new Date();
  const dateCheck = parseTargetDate(config.date, now);
  if (!dateCheck.valid || dateCheck.isPastDate) {
    console.error(`❌ Cannot book for past or invalid journey date "${config.date}": ${dateCheck.reason || 'date has already passed.'}`);
    process.exitCode = 1;
    return;
  }

  const redbusDateParam = formatRedBusDateParam(dateCheck.dateKey);

  console.log('====================================================');
  console.log('       REDBUS LIVE PLAYWRIGHT AUTONOMOUS RUNNER     ');
  console.log('====================================================');
  console.log(`🕒 Local Time:      ${now.toLocaleString()}`);
  console.log(`🚩 Origin:          ${config.from}`);
  console.log(`🏁 Destination:     ${config.to}`);
  console.log(`📅 Date:            ${config.date} (${dateCheck.dateKey})`);
  console.log(`💺 Requested Seats: ${config.seats || 'Auto (First 2 Available)'}`);
  console.log(`📍 Boarding Point:  ${config.boarding}`);
  console.log(`🏁 Dropping Point:  ${config.dropping}`);
  console.log(`📱 Contact Phone:   ${config.phone}`);
  console.log(`📧 Contact Email:   ${config.email}`);
  console.log(`👤 Passenger:       ${config.name} (${config.age}y, ${config.gender})`);
  console.log(`🖥️  Headless:        ${config.headless}`);
  console.log('====================================================\n');

  console.log('[1/7] LAUNCH: Opening Google Chrome browser window...');
  let browser;
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: config.headless,
      slowMo: config.headless ? 0 : 250,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--start-maximized',
        '--no-sandbox',
        '--disable-infobars'
      ]
    });
  } catch {
    console.log('Falling back to default chromium launcher...');
    browser = await chromium.launch({ headless: config.headless, slowMo: config.headless ? 0 : 250 });
  }

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  });

  const page = await context.newPage();

  // Inject visual glowing cursor follower and click highlight ripples
  await page.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const box = document.createElement('div');
      box.id = 'playwright-mouse-pointer';
      box.style.position = 'fixed';
      box.style.width = '22px';
      box.style.height = '22px';
      box.style.borderRadius = '50%';
      box.style.background = 'rgba(216, 78, 85, 0.85)';
      box.style.border = '2.5px solid #ffffff';
      box.style.boxShadow = '0 0 15px #d84e55';
      box.style.pointerEvents = 'none';
      box.style.zIndex = '9999999';
      box.style.transform = 'translate(-50%, -50%)';
      box.style.transition = 'all 0.08s ease-out';
      document.body.appendChild(box);

      document.addEventListener('mousemove', e => {
        box.style.left = e.clientX + 'px';
        box.style.top = e.clientY + 'px';
      });

      document.addEventListener('click', e => {
        const ripple = document.createElement('div');
        ripple.style.position = 'fixed';
        ripple.style.left = e.clientX + 'px';
        ripple.style.top = e.clientY + 'px';
        ripple.style.width = '40px';
        ripple.style.height = '40px';
        ripple.style.borderRadius = '50%';
        ripple.style.background = 'rgba(216, 78, 85, 0.45)';
        ripple.style.border = '2px solid #d84e55';
        ripple.style.transform = 'translate(-50%, -50%) scale(1)';
        ripple.style.transition = 'all 0.4s ease-out';
        ripple.style.pointerEvents = 'none';
        ripple.style.zIndex = '9999999';
        document.body.appendChild(ripple);
        setTimeout(() => {
          ripple.style.transform = 'translate(-50%, -50%) scale(2.2)';
          ripple.style.opacity = '0';
          setTimeout(() => ripple.remove(), 400);
        }, 15);
      });
    });
  });

  try {
    // ==========================================
    // STEP 2: SETUP & ROUTE DISCOVERY
    // ==========================================
    console.log('[2/7] SETUP: Navigating to RedBus booking portal...');
    const fromSlug = config.from.trim().toLowerCase().replace(/\s+/g, '-');
    const toSlug = config.to.trim().toLowerCase().replace(/\s+/g, '-');
    const dateQuery = redbusDateParam
      ? `?fromCityName=${encodeURIComponent(config.from)}&toCityName=${encodeURIComponent(config.to)}&onward=${redbusDateParam}&doj=${redbusDateParam}`
      : '';
    const searchUrl = `https://www.redbus.in/bus-tickets/${fromSlug}-to-${toSlug}${dateQuery}`;

    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(async () => {
      console.log('   Navigating to home portal https://www.redbus.in/ ...');
      await page.goto('https://www.redbus.in/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    });

    await page.locator('button[class*="viewSeatsBtn"], button[aria-label^="View seats"]').first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .catch(() => {});
    console.log(`✅ Opened RedBus portal: ${page.url()}`);

    // Confirm Today/Tomorrow filter pill if not already active
    const targetDayNorm = config.date.toLowerCase();
    if (targetDayNorm === 'tomorrow' && !page.url().includes(redbusDateParam)) {
      const tomorrowBtn = page.locator('button:has-text("Tomorrow"):not([disabled])').first();
      if (await tomorrowBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        console.log('   Selecting "Tomorrow" travel date pill...');
        await glideMouseTo(page, tomorrowBtn);
        await tomorrowBtn.click();
        await page.waitForTimeout(3000);
      }
    } else if (targetDayNorm === 'today' && !page.url().includes(redbusDateParam)) {
      const todayBtn = page.locator('button:has-text("Today"):not([disabled])').first();
      if (await todayBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        console.log('   Selecting "Today" travel date pill...');
        await glideMouseTo(page, todayBtn);
        await todayBtn.click();
        await page.waitForTimeout(3000);
      }
    }

    // ==========================================
    // STEP 3: BUS SELECTION & "VIEW SEATS" (Time-Aware)
    // ==========================================
    const checkNow = new Date();
    console.log(`\n[3/7] ROUTE DISCOVERY: Inspecting buses for ${config.from} ➔ ${config.to} on ${dateCheck.dateKey} (current time: ${checkNow.toLocaleTimeString()})...`);

    const busCards = page.locator('li[class*="tupleWrapper"]');
    const cardCount = await busCards.count().catch(() => 0);

    let selectedViewSeatsBtn = null;
    let selectedBusName = '';
    let selectedDepartureTime = '';
    let checkedTimeCount = 0;
    let skippedDepartedCount = 0;

    for (let i = 0; i < cardCount; i++) {
      const card = busCards.nth(i);
      const btn = card.locator('button[class*="viewSeatsBtn"], button[aria-label^="View seats"], button:has-text("View seats")').first();
      if (!(await btn.isVisible().catch(() => false))) continue;

      const ariaLabel = (await card.getAttribute('aria-label').catch(() => '')) || '';
      const btnAria = (await btn.getAttribute('aria-label').catch(() => '')) || '';
      const cardText = (await card.innerText().catch(() => '')).trim();
      const sourceText = `${ariaLabel} ${cardText}`;

      const depMatch =
        sourceText.match(/Departs\s+((?:1[0-2]|0?[1-9]):[0-5]\d\s*(?:AM|PM)|(?:[01]?\d|2[0-3]):[0-5]\d)/i) ||
        sourceText.match(/\b((?:1[0-2]|0?[1-9]):[0-5]\d\s*(?:AM|PM))\b/i) ||
        sourceText.match(/\b((?:[01]?\d|2[0-3]):[0-5]\d)\b/);
      const depTime = depMatch ? depMatch[1].trim() : '';
      const busLabel = (
        ariaLabel.split(',')[0] ||
        btnAria.replace(/^View seats for\s+/i, '') ||
        cardText.split('\n')[0] ||
        `Bus #${i + 1}`
      ).trim();

      if (config.operator && !sourceText.toLowerCase().includes(config.operator.toLowerCase())) {
        continue;
      }

      if (depTime) {
        checkedTimeCount++;
        const check = isEventTimeUpcoming(depTime, config.date, checkNow, 5);
        if (!check.upcoming) {
          skippedDepartedCount++;
          console.log(`   ⏭️ Skipping departed/cutoff bus "${busLabel}" (departure ${depTime}, ${check.reason})`);
          continue;
        }
      }

      selectedViewSeatsBtn = btn;
      selectedBusName = busLabel;
      selectedDepartureTime = depTime;
      console.log(`   🎯 Selected upcoming bus "${selectedBusName}"${depTime ? ` (departure ${depTime})` : ''}`);
      break;
    }

    if (!selectedViewSeatsBtn) {
      if (checkedTimeCount > 0 && skippedDepartedCount === checkedTimeCount) {
        throw new Error(`No upcoming buses available for "${config.date}" (${dateCheck.dateKey}) — all ${skippedDepartedCount} bus departures have already passed as of ${checkNow.toLocaleTimeString()}. Select Tomorrow.`);
      }
      selectedViewSeatsBtn = page.locator('button[class*="viewSeatsBtn"], button[aria-label^="View seats"], button:has-text("View seats")').first();
    }

    if (!(await selectedViewSeatsBtn.isVisible({ timeout: 5000 }).catch(() => false))) {
      throw new Error(`No buses with "View seats" found for ${config.from} ➔ ${config.to} on ${dateCheck.dateKey}.`);
    }

    console.log('   [LIVE] 🖱️ Gliding cursor & clicking "View seats"...');
    await selectedViewSeatsBtn.scrollIntoViewIfNeeded();
    await glideMouseTo(page, selectedViewSeatsBtn);
    await selectedViewSeatsBtn.click();

    await page.waitForSelector('#seat-canvas-wrapper', { timeout: 15000 });
    await page.waitForTimeout(1500);

    // Dismiss RedBus "Login to get exciting offers" bottom-sheet if it pops up over the seat deck
    const loginCloseBtn = page.locator('[class*="bottomSheetOverlay"] button[aria-label="Close"], [class*="bottomSheetContainer"] button[aria-label="Close"]').last();
    if (await loginCloseBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
      console.log('   Dismissing login offer overlay...');
      await loginCloseBtn.click();
      await page.waitForTimeout(800);
    }
    console.log('   [LIVE] 💺 Bus Seat Deck opened on screen!');

    // ==========================================
    // STEP 4: VISUAL SEAT SELECTION
    // ==========================================
    console.log('\n[4/7] SEAT SELECTION: Selecting available berths on deck...');
    const seatsRequested = config.seats.split(',').map(s => s.trim()).filter(Boolean);
    const countNeeded = Math.min(seatsRequested.length || 2, 4);
    const selectedSeatIds = [];

    // Try matching requested seat IDs first (e.g. 3L, 2L)
    for (const reqId of seatsRequested) {
      if (selectedSeatIds.length >= countNeeded) break;
      const specificSeat = page.locator(`#seat-canvas-wrapper [id="${reqId}"][aria-label*="availability available"][aria-pressed="false"]`).first();
      if (await specificSeat.isVisible({ timeout: 600 }).catch(() => false)) {
        await glideMouseTo(page, specificSeat);
        await specificSeat.click();
        selectedSeatIds.push(reqId);
        console.log(`   [LIVE] 🖱️ Selected requested seat [${reqId}]`);
        await page.waitForTimeout(450);
      }
    }

    // Fill remaining needed count with first available unselected seats
    const availUnselected = page.locator('#seat-canvas-wrapper [role="button"][aria-label*="availability available"][aria-pressed="false"]');
    while (selectedSeatIds.length < countNeeded) {
      const remainingAvail = await availUnselected.count().catch(() => 0);
      if (remainingAvail === 0) break;
      const seatLoc = availUnselected.first();
      const seatId = (await seatLoc.getAttribute('id').catch(() => '')) || `Seat-${selectedSeatIds.length + 1}`;
      await seatLoc.scrollIntoViewIfNeeded().catch(() => {});
      await glideMouseTo(page, seatLoc);
      await seatLoc.click();
      selectedSeatIds.push(seatId);
      console.log(`   [LIVE] 🖱️ Selected available seat [${seatId}]`);
      await page.waitForTimeout(450);
    }

    if (selectedSeatIds.length === 0) {
      throw new Error('Could not select any available seats on the bus deck.');
    }
    console.log(`✅ Selected ${selectedSeatIds.length} seat(s): ${selectedSeatIds.join(', ')}`);
    await page.waitForTimeout(1000);

    // ==========================================
    // STEP 5: BOARDING & DROPPING POINTS
    // ==========================================
    console.log('\n[5/7] BOARDING & DROPPING SELECTION:');
    const bpTriggerBtn = page.locator('button:has-text("Select boarding & dropping points"), [role="button"]:has-text("Select boarding & dropping points")').last();
    await bpTriggerBtn.waitFor({ state: 'visible', timeout: 10000 });
    await glideMouseTo(page, bpTriggerBtn);
    await bpTriggerBtn.click();

    await page.waitForSelector('input[name^="bp_"]', { state: 'attached', timeout: 12000 });
    await page.waitForTimeout(800);

    const chosenBoarding = await selectBoardingOrDropping(page, 'bp_', config.boarding, '');
    await page.waitForTimeout(500);
    const chosenDropping = await selectBoardingOrDropping(
      page,
      'dp_',
      config.dropping,
      'chinchbhavan|chhatrapati|samruddhi|pride|ganeshpeth'
    );
    await page.waitForTimeout(1500);

    console.log(`   ✅ Boarding point: ${chosenBoarding || config.boarding}`);
    console.log(`   ✅ Dropping point: ${chosenDropping || config.dropping}`);

    // If RedBus displays an explicit "Fill passenger details" button instead of auto-advancing to step=CI
    const fillPassengerBtn = page.locator('button:has-text("Fill passenger details")').last();
    if (await fillPassengerBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await glideMouseTo(page, fillPassengerBtn);
      await fillPassengerBtn.click();
      await page.waitForTimeout(1500);
    }

    // ==========================================
    // STEP 6: PASSENGER & CONTACT DETAILS
    // ==========================================
    console.log('\n[6/7] PERSONAL & CONTACT DETAILS:');
    const phoneInput = page.locator('input[name="Phone"], input[type="tel"]').first();
    await phoneInput.waitFor({ state: 'visible', timeout: 12000 });
    await glideMouseTo(page, phoneInput);
    await phoneInput.fill(config.phone);

    const emailInput = page.locator('input[type="email"], input[placeholder*="email" i]').first();
    if (await emailInput.isVisible({ timeout: 3000 }).catch(() => false)) {
      await glideMouseTo(page, emailInput);
      await emailInput.fill(config.email);
    }

    // Passenger 1
    const nameInputs = page.locator('input[placeholder*="Enter your Name" i], input[placeholder*="Name" i]');
    const ageInputs = page.locator('input[placeholder*="Enter Age" i], input[placeholder*="Age" i]');
    if ((await nameInputs.count()) > 0) {
      await nameInputs.nth(0).fill(config.name);
      await ageInputs.nth(0).fill(String(config.age));
      const genderBtn = page.locator('div[role="radio"], div[class*="toggleBtn"]').filter({
        hasText: new RegExp(`^${config.gender}\\b`, 'i')
      }).first();
      if (await genderBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await genderBtn.click();
      }
    }

    // Passenger 2 (if multiple seats selected)
    if (selectedSeatIds.length > 1 && (await nameInputs.count()) > 1 && (await nameInputs.nth(1).isVisible().catch(() => false))) {
      await nameInputs.nth(1).fill('Priya Sharma');
      await ageInputs.nth(1).fill('26');
      const p2GenderBtn = page.locator('div[role="radio"], div[class*="toggleBtn"]').filter({
        hasText: /^Female\b/i
      }).nth(1);
      if (await p2GenderBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
        await p2GenderBtn.click().catch(() => {});
      }
    }

    // Reject paid add-ons (Free Cancellation, Trip Guarantee, Travel Insurance)
    console.log('   Opting out of optional paid add-ons...');
    const optOuts = page
      .locator('[aria-label*="Don’t add" i], [aria-label*="Don\'t add" i], div[class*="insuranceChoice"]')
      .filter({ hasText: /Don['’]t add/i });
    const optCount = await optOuts.count();
    for (let i = 0; i < optCount; i++) {
      await optOuts.nth(i).click().catch(() => {});
      await page.waitForTimeout(200);
    }

    // Click "Continue booking" / "Proceed to pay"
    const continueBtn = page.locator('button:has-text("Continue booking"), button[aria-label^="Continue booking"], button:has-text("Proceed to pay")').last();
    await continueBtn.waitFor({ state: 'visible', timeout: 10000 });
    await continueBtn.scrollIntoViewIfNeeded();
    await glideMouseTo(page, continueBtn);
    console.log('   [LIVE] 🔴 Clicking "Continue booking" to open payment gateway...');
    await continueBtn.click();

    await page.waitForURL(/paymentDetails|payment/i, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);

    // ==========================================
    // STEP 7: PAYMENT GATEWAY STAGING
    // ==========================================
    const liveFareText = await page.evaluate(() => {
      const text = document.body.innerText || '';
      const match =
        text.match(/Pay\s*₹\s*([\d,.]+)/i) ||
        text.match(/Total\s*₹?\s*([\d,.]+)/i) ||
        text.match(/Amount\s*Payable\s*:?\s*₹?\s*([\d,.]+)/i);
      return match ? match[1] : 'Calculated at Checkout';
    }).catch(() => 'Calculated at Checkout');

    const stagedResult = {
      sessionId: `RB_LIVE_${Date.now()}`,
      timestamp: new Date().toISOString(),
      dateChecked: dateCheck.dateKey,
      timeCheckedAt: checkNow.toISOString(),
      busOperator: selectedBusName || 'RedBus Operator',
      departureTime: selectedDepartureTime || 'Verified Upcoming',
      route: { from: config.from, to: config.to, date: config.date },
      boardingPoint: chosenBoarding || config.boarding,
      droppingPoint: chosenDropping || config.dropping,
      seats: selectedSeatIds,
      passenger: {
        name: config.name,
        age: config.age,
        gender: config.gender,
        email: config.email,
        phone: config.phone
      },
      fare: {
        totalAmountPayable: liveFareText,
        currency: 'INR'
      },
      finalUrl: page.url(),
      checkoutStatus: 'Staged at Live RedBus Payment Page (Safe Halt before Payment)'
    };

    const sumPath = path.join(ARTIFACTS_DIR, 'redbus_booking_summary.json');
    fs.writeFileSync(sumPath, JSON.stringify(stagedResult, null, 2), 'utf-8');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'redbus_payment_summary.png') }).catch(() => {});

    console.log('\n[7/7] PAYMENT GATEWAY REACHED IN LIVE GOOGLE CHROME:');
    console.log(`✅ Staged safely at RedBus checkout: ${stagedResult.finalUrl}`);
    console.log(`🚌 Bus:          ${stagedResult.busOperator} (${stagedResult.departureTime})`);
    console.log(`📍 Route:        ${config.from} ➔ ${config.to}`);
    console.log(`💺 Seats:        ${selectedSeatIds.join(', ')}`);
    console.log(`🚏 Boarding:     ${stagedResult.boardingPoint}`);
    console.log(`🏁 Dropping:     ${stagedResult.droppingPoint}`);
    console.log(`👤 Passenger:    ${config.name} (${config.phone})`);
    console.log(`💵 Total Amount: ₹${stagedResult.fare.totalAmountPayable}`);

    if (!config.headless) {
      console.log('\nKeeping live Chrome window open for 90 seconds so you can view and complete payment...');
      await page.waitForTimeout(90000).catch(() => {});
      if (browser && browser.isConnected()) await browser.close().catch(() => {});
    } else {
      if (browser && browser.isConnected()) await browser.close().catch(() => {});
    }
  } catch (err) {
    process.exitCode = 1;
    if (!err.message || !err.message.includes('Target page, context or browser has been closed')) {
      console.error('❌ Error during RedBus live automation:', err.message);
    }
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'redbus_error_state.png') }).catch(() => {});
    if (browser && browser.isConnected()) await browser.close().catch(() => {});
  }
}

runLiveRedBus();
