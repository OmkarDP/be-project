let currentPlatform = "bookmyshow";
let isRunning = false;
let socket = null;
let reconnectTimer = null;

const tabBMS = document.getElementById("tabBMS");
const tabRedBus = document.getElementById("tabRedBus");
const targetPill = document.getElementById("targetPill");
const formBMS = document.getElementById("formBMS");
const formRedBus = document.getElementById("formRedBus");
const btnExecute = document.getElementById("btnExecute");
const btnClearLogs = document.getElementById("btnClearLogs");
const terminalBody = document.getElementById("terminalBody");
const statusPill = document.getElementById("statusPill");
const statusText = document.getElementById("statusText");
const headedCheckbox = document.getElementById("headedCheckbox");

const getValue = (id) => document.getElementById(id)?.value?.trim() ?? "";

const getInt = (id) => {
  const value = getValue(id);
  return value === "" ? NaN : Number(value);
};

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const isValidIndianMobile = (mobile) => /^[6-9]\d{9}$/.test(mobile);

function isPastDateInput(dateStr) {
  const raw = String(dateStr || "").trim().toLowerCase();
  if (!raw) return false;
  if (raw === "today" || raw === "tomorrow" || raw === "day after" || raw === "day after tomorrow") {
    return false;
  }
  if (raw === "yesterday") return true;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return true;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetStart = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  return targetStart < todayStart;
}

// Platform switching
tabBMS.addEventListener("click", () => setPlatform("bookmyshow"));
tabRedBus.addEventListener("click", () => setPlatform("redbus"));

function updateTargetPill() {
  const targets = {
    bookmyshow: "https://in.bookmyshow.com",
    redbus: "https://www.redbus.in",
  };

  targetPill.textContent = targets[currentPlatform];
}

function setPlatform(platform) {
  if (isRunning) return;

  currentPlatform = platform;

  const isBMS = platform === "bookmyshow";

  tabBMS.classList.toggle("active", isBMS);
  tabRedBus.classList.toggle("active", !isBMS);

  formBMS.classList.toggle("active", isBMS);
  formRedBus.classList.toggle("active", !isBMS);

  updateTargetPill();

  appendLog(`Switched platform: ${isBMS ? "BookMyShow" : "RedBus"}`, "info");
}

// Logging
function appendLog(message, level = "info", timestamp = null) {
  const line = document.createElement("div");
  line.className = `log-line ${level}`;

  const time = document.createElement("span");
  time.className = "log-time";
  time.textContent = timestamp || new Date().toLocaleTimeString();

  const text = document.createElement("span");
  text.className = "log-msg";
  text.textContent = String(message);

  line.append(time, text);
  terminalBody.appendChild(line);
  terminalBody.scrollTop = terminalBody.scrollHeight;
}

btnClearLogs.addEventListener("click", () => {
  terminalBody.replaceChildren();
  appendLog("Console logs cleared.");
});

// WebSocket
function initWebSocket() {
  if (
    socket &&
    (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)
  ) {
    return;
  }

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";

  socket = new WebSocket(`${protocol}//${window.location.host}/ws`);

  socket.onopen = () => {
    appendLog("WebSocket connection established.");
  };

  socket.onmessage = (event) => {
    try {
      handleSocketMessage(JSON.parse(event.data));
    } catch (error) {
      console.error("Invalid WebSocket message:", error);
      appendLog("Received an invalid WebSocket message.", "error");
    }
  };

  socket.onerror = () => {
    appendLog("WebSocket connection error.", "error");
  };

  socket.onclose = () => {
    socket = null;
    clearTimeout(reconnectTimer);

    reconnectTimer = setTimeout(initWebSocket, 2000);
  };
}

function handleSocketMessage(data) {
  switch (data.type) {
    case "connected":
      break;

    case "start":
      setRunningState(true);
      appendLog(data.message || "Automation started.", "info", data.timestamp);
      break;

    case "log":
      appendLog(data.text || "", data.level || "info", data.timestamp);
      break;

    case "finish":
      setRunningState(false);

      if (data.status === "success") {
        appendLog(
          data.result?.message || "Automation completed successfully.",
          "success",
          data.timestamp,
        );
      } else {
        appendLog(`Automation failed: ${data.error || "Unknown error"}`, "error", data.timestamp);
      }
      break;

    default:
      console.warn("Unknown WebSocket event:", data.type);
  }
}

function setRunningState(running) {
  isRunning = running;

  statusPill.classList.toggle("running", running);
  statusText.textContent = running ? "Running Automation..." : "Ready";

  btnExecute.disabled = running;

  const buttonText = btnExecute.querySelector(".btn-text");
  if (buttonText) {
    buttonText.textContent = running ? "Executing Playwright..." : "Execute Playwright Automation";
  }

  // Prevent switching platforms while a job is running.
  tabBMS.disabled = running;
  tabRedBus.disabled = running;
}

// Build and validate the request
function buildParams() {
  const errors = [];
  let params = { headless: !headedCheckbox.checked };

  if (currentPlatform === "bookmyshow") {
    params = {
      ...params,
      city: getValue("bmsCity"),
      movieQuery: getValue("bmsMovie"),
      theater: getValue("bmsTheater"),
      date: getValue("bmsDate"),
      maxPrice: getInt("bmsMaxPrice"),
      ticketCount: getInt("bmsTickets"),
      email: getValue("bmsEmail"),
      mobile: getValue("bmsMobile"),
      payWindowSeconds: getInt("bmsPayWindow"),
    };

    if (!params.city) errors.push("City is required.");
    if (!params.movieQuery) errors.push("Movie title is required.");
    if (!params.theater) errors.push("Preferred theater is required.");
    if (!params.date) errors.push("Show date is required.");
    else if (isPastDateInput(params.date)) errors.push("Selected show date has already passed.");

    if (
      !Number.isInteger(params.ticketCount) ||
      params.ticketCount < 1 ||
      params.ticketCount > 20
    ) {
      errors.push("Ticket count must be between 1 and 20.");
    }

    if (!Number.isFinite(params.maxPrice) || params.maxPrice < 50) {
      errors.push("Maximum ticket price must be at least ₹50.");
    }

    if (!isValidEmail(params.email)) {
      errors.push("Enter a valid email address.");
    }

    if (!isValidIndianMobile(params.mobile)) {
      errors.push("Enter a valid 10-digit Indian mobile number.");
    }

    if (
      !Number.isInteger(params.payWindowSeconds) ||
      params.payWindowSeconds < 60 ||
      params.payWindowSeconds > 1800
    ) {
      errors.push("Payment window must be between 60 and 1800 seconds.");
    }
  } else {
    params = {
      ...params,
      source: getValue("rbSource"),
      destination: getValue("rbDestination"),
      travelDate: getValue("rbDate"),
      passengerName: getValue("rbName"),
      age: getInt("rbAge"),
      gender: getValue("rbGender"),
      email: getValue("rbEmail"),
      phone: getValue("rbPhone"),
    };

    if (!params.source) errors.push("Source city is required.");
    if (!params.destination) errors.push("Destination city is required.");

    if (
      params.source &&
      params.destination &&
      params.source.toLowerCase() === params.destination.toLowerCase()
    ) {
      errors.push("Source and destination must be different.");
    }

    if (!params.travelDate) errors.push("Travel date is required.");
    else if (isPastDateInput(params.travelDate)) errors.push("Selected travel date has already passed.");
    if (!params.passengerName) errors.push("Passenger name is required.");

    if (!Number.isInteger(params.age) || params.age < 1 || params.age > 120) {
      errors.push("Enter a valid passenger age.");
    }

    if (!params.gender) errors.push("Select passenger gender.");
    if (!isValidEmail(params.email)) errors.push("Enter a valid email address.");

    if (!isValidIndianMobile(params.phone)) {
      errors.push("Enter a valid 10-digit Indian mobile number.");
    }
  }

  return { params, errors };
}

// Execute automation
async function triggerAutomation() {
  if (isRunning) return;

  const { params, errors } = buildParams();

  if (errors.length) {
    errors.forEach((error) => appendLog(error, "error"));
    return;
  }

  const confirmed = window.confirm(
    `Run live automation for ${currentPlatform.toUpperCase()}?\n\n` +
      "This interacts with the real booking website. Review the details, " +
      "complete any required verification yourself, and confirm payment manually.",
  );

  if (!confirmed) {
    appendLog("Automation request cancelled by user.");
    return;
  }

  appendLog(
    `Submitting ${currentPlatform.toUpperCase()} automation request (time check ${new Date().toLocaleTimeString()}: past showtimes/departures will be skipped).`,
    "info",
  );

  try {
    // Avoid duplicate requests while waiting for the server response.
    setRunningState(true);

    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        platform: currentPlatform,
        params,
      }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(result.error || `Request failed with HTTP ${response.status}`);
    }

    appendLog(result.message || "Automation request accepted by the server.", "success");

    if (result.status === "completed" || result.status === "failed") {
      setRunningState(false);
    }
  } catch (error) {
    appendLog(`Request error: ${error.message}`, "error");
    setRunningState(false);
  }
}

btnExecute.addEventListener("click", triggerAutomation);

// Enter submits only when an input/select is focused inside the active form.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) {
    return;
  }

  const activeElement = document.activeElement;
  const activeForm = currentPlatform === "bookmyshow" ? formBMS : formRedBus;

  if (
    activeElement &&
    activeForm.contains(activeElement) &&
    ["INPUT", "SELECT"].includes(activeElement.tagName)
  ) {
    event.preventDefault();
    triggerAutomation();
  }
});

// Initialize
updateTargetPill();
initWebSocket();
