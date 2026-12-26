const CONFIG = {
  serverId: "srv-1",
  apiBase: "/api",
  wsUrl: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/console`,
  useMock: true, // Switch to false once your backend API & WebSocket are live
  maxLogLines: 250,
};

const statusBadge = document.getElementById("statusBadge");
const consoleLog = document.getElementById("consoleLog");
const cmdInput = document.getElementById("cmdInput");

const cpuText = document.getElementById("cpuText");
const cpuBar = document.getElementById("cpuBar");
const ramText = document.getElementById("ramText");
const ramBar = document.getElementById("ramBar");
const diskText = document.getElementById("diskText");
const diskBar = document.getElementById("diskBar");

const commandHistory = [];
let historyIndex = -1;
let socket = null;

function setStatus(state) {
  const map = {
    online: { label: "Online", cls: "badge" },
    offline: { label: "Offline", cls: "badge offline" },
    starting: { label: "Starting", cls: "badge starting" },
    restarting: { label: "Restarting", cls: "badge starting" },
  };
  const current = map[state] || map.offline;
  statusBadge.className = current.cls;
  statusBadge.textContent = current.label;
}

function updateStats({ cpu, ramUsed, ramTotal, diskUsed, diskTotal }) {
  const safePercent = (used, total) =>
    total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

  if (typeof cpu === "number") {
    const pct = Math.min(100, Math.max(0, Math.round(cpu)));
    cpuText.textContent = `${pct}%`;
    cpuBar.style.width = `${pct}%`;
  }

  if (typeof ramUsed === "number" && typeof ramTotal === "number") {
    ramText.textContent = `${ramUsed.toFixed(1)} / ${ramTotal.toFixed(1)} GB`;
    ramBar.style.width = `${safePercent(ramUsed, ramTotal)}%`;
  }

  if (typeof diskUsed === "number" && typeof diskTotal === "number") {
    diskText.textContent = `${diskUsed.toFixed(1)} / ${diskTotal.toFixed(1)} GB`;
    diskBar.style.width = `${safePercent(diskUsed, diskTotal)}%`;
  }
}

function appendLog(line, source = "PANEL") {
  const time = new Date().toTimeString().slice(0, 8);
  const formatted = source ? `[${time} ${source}]: ${line}` : line;
  const lines = consoleLog.textContent ? consoleLog.textContent.split("\n") : [];

  lines.push(formatted);
  if (lines.length > CONFIG.maxLogLines) {
    lines.splice(0, lines.length - CONFIG.maxLogLines);
  }

  consoleLog.textContent = lines.join("\n");
  consoleLog.scrollTop = consoleLog.scrollHeight;
}

async function sendPower(signal) {
  if (signal === "stop") setStatus("offline");
  else if (signal === "restart") setStatus("restarting");
  else setStatus("starting");

  appendLog(`Power action requested: ${signal}`);

  if (CONFIG.useMock) {
    setTimeout(() => {
      if (signal === "stop") {
        updateStats({ cpu: 0, ramUsed: 0, ramTotal: 4.0 });
        appendLog("Server stopped.", "INFO");
      } else {
        setStatus("online");
        updateStats({ cpu: 28, ramUsed: 2.9, ramTotal: 4.0 });
        appendLog("Done! Server is online.", "INFO");
      }
    }, 1200);
    return;
  }

  try {
    const res = await fetch(`${CONFIG.apiBase}/servers/${CONFIG.serverId}/power`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signal }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    appendLog(`Power request failed: ${err.message}`, "ERROR");
  }
}

async function sendCommand(event) {
  event.preventDefault();
  const command = cmdInput.value.trim();
  if (!command) return;

  commandHistory.unshift(command);
  historyIndex = -1;
  appendLog(`> ${command}`, "");
  cmdInput.value = "";

  if (CONFIG.useMock) {
    appendLog(`Executed "${command}" (mock mode)`);
    return;
  }

  try {
    const res = await fetch(`${CONFIG.apiBase}/servers/${CONFIG.serverId}/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    appendLog(`Command failed: ${err.message}`, "ERROR");
  }
}

function connectConsoleStream() {
  if (CONFIG.useMock) return;

  socket = new WebSocket(`${CONFIG.wsUrl}?serverId=${encodeURIComponent(CONFIG.serverId)}`);

  socket.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === "log") appendLog(payload.line, "");
      if (payload.type === "status") setStatus(payload.state);
      if (payload.type === "stats") updateStats(payload);
    } catch {
      appendLog(event.data, "");
    }
  };

  socket.onclose = () => {
    setTimeout(connectConsoleStream, 3000);
  };
}

cmdInput.addEventListener("keydown", (event) => {
  if (event.key === "ArrowUp" && commandHistory.length > 0) {
    event.preventDefault();
    historyIndex = Math.min(historyIndex + 1, commandHistory.length - 1);
    cmdInput.value = commandHistory[historyIndex];
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    historyIndex = Math.max(historyIndex - 1, -1);
    cmdInput.value = historyIndex === -1 ? "" : commandHistory[historyIndex];
  }
});

connectConsoleStream();
