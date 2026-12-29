
"use strict";

// ==========================================
// BLOCKHOST - FRONTEND CONTROLLER
// ==========================================

const $ = (id) => document.getElementById(id);

const state = {
    user: null,
    servers: [],
    selectedServer: null,
    selectedPlan: null,
    availablePlans: [],
    authMode: "login",
    busy: false,
    dashboardLoading: false,
    dashboardError: null,
    plansLoading: false
};

// ==========================================
// UI HELPERS
// ==========================================

function showToast(message) {
    const toast = $("toast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}

function showView(view) {
    $("homeView").hidden = view !== "home";
    $("panelView").hidden = view !== "panel";
    $("authView").hidden = view !== "auth";

    if ($("adminView")) {
        $("adminView").hidden = true;
    }
}

function setMessage(id, message) {
    const element = $(id);

    if (element) {
        element.textContent = message;
    }
}

function setBusy(value) {
    state.busy = value;

    document.querySelectorAll(
        "button[type='submit'], .power-actions button"
    ).forEach(button => {
        button.disabled = value;
    });

    updateCreateButton();
}

function formatMemory(value) {
    if (value === undefined || value === null) {
        return "--";
    }

    const gb = Number(value) / 1024;

    return gb >= 1
        ? `${gb.toFixed(1)} GB`
        : `${value} MB`;
}

function formatPrice(priceCents) {
    const price = Number(priceCents || 0) / 100;

    return new Intl.NumberFormat("en-GB", {
        style: "currency",
        currency: "EUR"
    }).format(price);
}

function getGameName(game) {
    return game === "rust" ? "Rust" : "Minecraft";
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

// ==========================================
// NAVIGATION
// ==========================================

function openHome() {
    showView("home");
    closeDropdown();
}

function openAuth(mode = "login") {
    state.authMode = mode;

    $("authTitle").textContent =
        mode === "login" ? "Login" : "Create account";

    $("authSubmit").textContent =
        mode === "login" ? "Login" : "Register";

    $("switchAuthBtn").textContent =
        mode === "login"
            ? "Create an account"
            : "Already have an account? Login";

    $("passwordInput").autocomplete =
        mode === "login" ? "current-password" : "new-password";

    setMessage("authMessage", "");
    $("authForm").reset();

    showView("auth");
}

function openPanel(server) {
    if (!server) return;

    state.selectedServer = server;

    $("crumbName").textContent = server.name;
    $("sidebarName").textContent = server.name;
    $("panelName").textContent = server.name;

    $("panelMeta").textContent =
        `${getGameName(server.game)} · ${server.planName || "Demo plan"} · ${formatMemory(server.memoryMb)} RAM · ${server.storageGb || "--"} GB storage · Local demo`;

    $("startBtn").disabled = true;
    $("stopBtn").disabled = true;
    $("refreshLogsBtn").disabled = false;

    $("startBtn").title = "Unavailable for demo servers";
    $("stopBtn").title = "Unavailable for demo servers";

    setMessage(
        "panelMessage",
        "DEMO SERVER: This is only a local preview. No payment was taken and no real game server was created. Server power controls are unavailable."
    );

    updateServerStatus(server);

    showView("panel");
    refreshLogs();
}

function closeDropdown() {
    $("serversDropdown").hidden = true;
    $("myServersBtn").setAttribute("aria-expanded", "false");
}

// ==========================================
// AUTHENTICATION
// ==========================================

async function handleAuth(event) {
    event.preventDefault();

    if (state.busy) return;

    const username = $("usernameInput").value.trim();
    const password = $("passwordInput").value;

    setBusy(true);
    setMessage("authMessage", "Please wait...");

    try {
        if (state.authMode === "login") {
            const user = await BlockHostAPI.login(username, password);

            state.user = user;
            state.servers = [];
            state.dashboardError = null;

            updateAccountUI();

            showToast("Login successful!");

            setMessage("authMessage", "");
            openHome();

            await loadDashboard();
        } else {
            await BlockHostAPI.register(username, password);

            showToast("Account created. Please log in.");

            openAuth("login");

            setMessage(
                "authMessage",
                "Registration successful. Log in now."
            );
        }
    } catch (error) {
        setMessage("authMessage", error.message);
    } finally {
        setBusy(false);
    }
}

async function logout() {
    try {
        await BlockHostAPI.logout();
    } catch (error) {
        console.error("Logout error:", error);
    }

    state.user = null;
    state.servers = [];
    state.selectedServer = null;
    state.selectedPlan = null;
    state.dashboardLoading = false;
    state.dashboardError = null;

    updateAccountUI();
    renderServers();

    showToast("Logged out.");
    openHome();
}

function updateAccountUI() {
    const loggedIn = Boolean(state.user);

    $("loginOpenBtn").hidden = loggedIn;
    $("registerOpenBtn").hidden = loggedIn;
    $("logoutBtn").hidden = !loggedIn;
    $("serverMenu").hidden = !loggedIn;

    $("avatar").textContent = loggedIn
        ? state.user.username.slice(0, 2).toUpperCase()
        : "?";

    $("serverSubtitle").textContent = loggedIn
        ? "Your demo servers are stored locally in this browser."
        : "Log in to view your servers.";
}

// ==========================================
// DASHBOARD
// ==========================================

async function loadDashboard() {
    if (!state.user) {
        openAuth("login");
        return;
    }

    openHome();

    state.dashboardLoading = true;
    state.dashboardError = null;

    setMessage("serverSubtitle", "Loading demo servers...");

    $("connectionTag").textContent = "DEMO MODE";
    $("connectionTag").classList.remove("connected");

    renderServers();

    try {
        const result = await BlockHostAPI.dashboard();

        state.servers = Array.isArray(result.servers)
            ? result.servers
            : [];

        state.dashboardError = null;
        state.dashboardLoading = false;

        $("connectionTag").textContent = "DEMO MODE";
        $("connectionTag").classList.remove("connected");

        renderServers();
        updateAccountUI();
    } catch (error) {
        console.error("Dashboard loading failed:", error);

        state.dashboardLoading = false;
        state.dashboardError = error.message;

        $("connectionTag").textContent = "DEMO ERROR";
        $("connectionTag").classList.remove("connected");

        setMessage(
            "serverSubtitle",
            "Could not load your demo servers."
        );

        renderServers();
        showToast(error.message);
    }
}

// ==========================================
// SERVER RENDERING
// ==========================================

function renderServers() {
    const grid = $("serverGrid");
    const dropdown = $("dropdownServers");

    grid.innerHTML = "";
    dropdown.innerHTML = "";

    if (!state.user) {
        grid.innerHTML = `
            <article class="add-card" id="loginCard">
                <span class="plus">+</span>
                <b>Login to BlockHost</b>
                <small>Sign in to access your servers.</small>
            </article>
        `;

        $("loginCard").addEventListener(
            "click",
            () => openAuth("login")
        );

        $("connectionTag").textContent = "NOT CONNECTED";
        return;
    }

    if (state.dashboardLoading) {
        grid.innerHTML = `
            <article class="add-card">
                <span class="plus">...</span>
                <b>Loading demo servers</b>
                <small>Loading local demo entries...</small>
            </article>
        `;

        dropdown.innerHTML = "<p>Loading servers...</p>";
        return;
    }

    if (state.dashboardError) {
        const errorCard = document.createElement("article");
        errorCard.className = "add-card";

        const title = document.createElement("b");
        title.textContent = "Could not load servers";

        const description = document.createElement("small");
        description.textContent = state.dashboardError;

        const retryButton = document.createElement("button");
        retryButton.type = "button";
        retryButton.className = "open-panel";
        retryButton.textContent = "Try again";
        retryButton.addEventListener("click", loadDashboard);

        errorCard.append(title, description, retryButton);
        grid.appendChild(errorCard);

        dropdown.textContent = "Unable to load servers.";
        return;
    }

    state.servers.forEach((server, index) => {
        const card = document.createElement("article");
        card.className = "server-card";

        const gameName = getGameName(server.game);

        card.innerHTML = `
            <div class="card-top">
                <span class="game-icon">${escapeHTML(
                    gameName.charAt(0)
                )}</span>
                <span class="status offline">
                    <i></i> Offline
                </span>
            </div>

            <h3>
                ${escapeHTML(server.name)}
                <span class="demo-label">DEMO</span>
            </h3>

            <p class="server-desc">
                ${escapeHTML(gameName)} · ${escapeHTML(server.planName || "Demo plan")}
            </p>

            <div class="demo-server-notice">
                Not a real server. No payment or hosting resources involved.
            </div>

            <div class="metrics">
                <div>
                    <b>${formatMemory(server.memoryMb)}</b>
                    <span>Demo memory</span>
                </div>
                <div>
                    <b>${escapeHTML(String(server.storageGb || "--"))} GB</b>
                    <span>Storage</span>
                </div>
                <div>
                    <b>${formatPrice(server.priceCents)}</b>
                    <span>Demo price</span>
                </div>
            </div>

            <button class="open-panel">
                Open demo panel <span>↗</span>
            </button>
        `;

        card.querySelector("button").addEventListener("click", () => {
            openPanel(server);
        });

        grid.appendChild(card);

        const dropdownButton = document.createElement("button");
        dropdownButton.className = "dropdown-server";

        dropdownButton.innerHTML = `
            <span class="mini-icon">
                ${escapeHTML(gameName.charAt(0))}
            </span>
            <span>
                <b>${escapeHTML(server.name)}</b>
                <small>${escapeHTML(gameName)} · Demo</small>
            </span>
            <i class="dot offline"></i>
        `;

        dropdownButton.addEventListener("click", () => {
            openPanel(server);
            closeDropdown();
        });

        dropdown.appendChild(dropdownButton);
    });

    const addCard = document.createElement("article");
    addCard.className = "add-card";
    addCard.id = "addServerBtn";

    addCard.innerHTML = `
        <span class="plus">+</span>
        <b>Add a demo server</b>
        <small>Choose Minecraft or Rust and preview the plans.</small>
    `;

    addCard.addEventListener("click", openCreateDialog);
    grid.appendChild(addCard);

    if (state.servers.length === 0) {
        dropdown.innerHTML = "<p>No demo servers yet.</p>";
    }
}

// ==========================================
// SERVER STATUS
// ==========================================

function getServerStatus(server) {
    if (server.demo) return false;

    return server.status === "online" ||
        server.status === "running";
}

function updateServerStatus(server) {
    const online = getServerStatus(server);
    const badge = $("statusBadge");

    badge.className =
        `status large ${online ? "online" : "offline"}`;

    badge.innerHTML = `
        <i></i> ${online ? "Online" : "Offline"}
    `;

    $("sideDot").className =
        `dot ${online ? "online" : "offline"}`;

    $("sideStatus").textContent =
        online ? "Online" : "Demo · Not running";

    $("cpuText").textContent = "--";
    $("ramText").textContent = formatMemory(server.memoryMb);
    $("diskText").textContent =
        server.storageGb ? `${server.storageGb} GB` : "--";

    $("cpuBar").style.width = "0%";
    $("ramBar").style.width = "0%";
    $("diskBar").style.width = "0%";
}

// ==========================================
// SERVER POWER CONTROLS
// ==========================================

async function performPowerAction(action) {
    const server = state.selectedServer;

    if (!server || state.busy) return;

    if (server.demo) {
        setMessage(
            "panelMessage",
            "Demo mode: Starting and stopping are disabled because no real server exists."
        );

        showToast("Power controls are unavailable in demo mode.");
        return;
    }

    setBusy(true);
    setMessage("panelMessage", `${action} request in progress...`);

    try {
        if (action === "start") {
            await BlockHostAPI.startServer(server.id);
        }

        if (action === "stop") {
            await BlockHostAPI.stopServer(server.id);
        }

        showToast(`Server ${action} request sent.`);

        await loadDashboard();

        const updated = state.servers.find(
            item => item.id === server.id
        );

        if (updated) {
            openPanel(updated);
        }
    } catch (error) {
        setMessage("panelMessage", error.message);
        showToast(error.message);
    } finally {
        setBusy(false);
    }
}

// ==========================================
// SERVER LOGS
// ==========================================

async function refreshLogs() {
    const server = state.selectedServer;

    if (!server) return;

    $("consoleLog").textContent = "Loading demo information...";

    try {
        const result = await BlockHostAPI.serverLogs(server.id);
        const logs = result.logs;

        $("consoleLog").textContent =
            Array.isArray(logs)
                ? logs.join("\n")
                : String(logs ?? "No logs available.");
    } catch (error) {
        $("consoleLog").textContent =
            `Unable to load logs: ${error.message}`;
    }
}

// ==========================================
// CREATE DEMO SERVER - PLAN SELECTION
// ==========================================

function updateCreateButton() {
    const button = $("createDemoServerBtn");

    if (!button) return;

    button.disabled =
        state.busy ||
        state.plansLoading ||
        !state.selectedPlan;
}

function renderPlans() {
    const list = $("planList");
    const info = $("selectedPlanInfo");

    list.innerHTML = "";
    info.hidden = true;

    if (state.plansLoading) {
        list.innerHTML = `
            <div class="plan-loading">
                Loading available plans...
            </div>
        `;

        updateCreateButton();
        return;
    }

    if (state.availablePlans.length === 0) {
        list.innerHTML = `
            <div class="plan-empty">
                No active plans are available for this game yet.
                Please check back later.
            </div>
        `;

        updateCreateButton();
        return;
    }

    state.availablePlans.forEach(plan => {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "plan-option";

        if (
            state.selectedPlan &&
            String(state.selectedPlan.id) === String(plan.id)
        ) {
            button.classList.add("selected");
        }

        button.innerHTML = `
            <strong>${escapeHTML(plan.name)}</strong>
            <span class="plan-price">${formatPrice(plan.price_cents)}</span>
            <small>${escapeHTML(plan.description || "Game server plan")}</small>
            <small>
                ${formatMemory(plan.memory_mb)} RAM ·
                ${escapeHTML(String(plan.storage_gb))} GB storage
            </small>
            <span class="plan-demo">DEMO PRICE · NO PAYMENT</span>
        `;

        button.addEventListener("click", () => {
            state.selectedPlan = plan;
            renderPlans();
        });

        list.appendChild(button);
    });

    if (state.selectedPlan) {
        info.hidden = false;

        info.textContent =
            `${state.selectedPlan.name} selected · ` +
            `${formatMemory(state.selectedPlan.memory_mb)} RAM · ` +
            `${state.selectedPlan.storage_gb} GB storage · ` +
            `${formatPrice(state.selectedPlan.price_cents)} demo price. ` +
            `This is not a real purchase.`;
    }

    updateCreateButton();
}

async function loadPlansForGame(game) {
    state.selectedPlan = null;
    state.availablePlans = [];
    state.plansLoading = true;

    renderPlans();

    try {
        const result = await BlockHostAPI.availablePlans(game);

        state.availablePlans = Array.isArray(result.plans)
            ? result.plans
            : [];

        state.plansLoading = false;
        renderPlans();
    } catch (error) {
        state.plansLoading = false;

        $("planList").innerHTML = `
            <div class="plan-empty">
                Could not load plans: ${escapeHTML(error.message)}
            </div>
        `;

        updateCreateButton();
    }
}

function handleGameChange() {
    const game = $("newServerGame").value;

    state.selectedPlan = null;

    $("eulaField").hidden = game !== "minecraft";
    $("eulaAccepted").checked = false;
    $("eulaAccepted").required = game === "minecraft";

    loadPlansForGame(game);
}

function openCreateDialog() {
    if (!state.user) {
        openAuth("login");
        return;
    }

    $("createServerForm").reset();

    $("newServerGame").value = "minecraft";
    $("eulaField").hidden = false;
    $("eulaAccepted").required = true;

    state.selectedPlan = null;
    state.availablePlans = [];

    setMessage("createMessage", "");

    $("createServerDialog").hidden = false;

    loadPlansForGame("minecraft");
}

function closeCreateDialog() {
    $("createServerDialog").hidden = true;

    state.selectedPlan = null;
    state.availablePlans = [];
    state.plansLoading = false;
}

async function createServer(event) {
    event.preventDefault();

    if (state.busy) return;

    const name = $("newServerName").value.trim();
    const game = $("newServerGame").value;
    const plan = state.selectedPlan;
    const eulaAccepted = game === "minecraft"
        ? $("eulaAccepted").checked
        : false;

    if (!/^[a-zA-Z0-9_-]{3,24}$/.test(name)) {
        setMessage(
            "createMessage",
            "Server name must be 3–24 characters and contain only letters, numbers, underscores or hyphens."
        );
        return;
    }

    if (!plan) {
        setMessage("createMessage", "Please select a plan.");
        return;
    }

    if (game === "minecraft" && !eulaAccepted) {
        setMessage(
            "createMessage",
            "You must accept the Minecraft EULA."
        );
        return;
    }

    setBusy(true);

    setMessage(
        "createMessage",
        "Creating local demo entry. No real server will be created..."
    );

    try {
        const result = await BlockHostAPI.createServer(
            name,
            game,
            plan,
            eulaAccepted
        );

        if (!result.demo) {
            throw new Error(
                "Unexpected response: demo mode was not confirmed."
            );
        }

        closeCreateDialog();

        showToast(
            "Demo entry created. No payment or real server was created."
        );

        await loadDashboard();
    } catch (error) {
        setMessage("createMessage", error.message);
    } finally {
        setBusy(false);
    }
}

// ==========================================
// EVENT LISTENERS
// ==========================================

$("authForm").addEventListener("submit", handleAuth);

$("switchAuthBtn").addEventListener("click", () => {
    openAuth(
        state.authMode === "login" ? "register" : "login"
    );
});

$("loginOpenBtn").addEventListener(
    "click",
    () => openAuth("login")
);

$("registerOpenBtn").addEventListener(
    "click",
    () => openAuth("register")
);

$("logoutBtn").addEventListener("click", logout);

$("brandHome").addEventListener("click", event => {
    event.preventDefault();
    openHome();
});

$("homeLink").addEventListener("click", event => {
    event.preventDefault();
    openHome();
});

$("heroServersBtn").addEventListener("click", () => {
    $("serverOverview").scrollIntoView({
        behavior: "smooth"
    });
});

$("backHomeBtn").addEventListener("click", openHome);

$("myServersBtn").addEventListener("click", () => {
    const dropdown = $("serversDropdown");

    dropdown.hidden = !dropdown.hidden;

    $("myServersBtn").setAttribute(
        "aria-expanded",
        String(!dropdown.hidden)
    );
});

$("startBtn").addEventListener("click", () => {
    performPowerAction("start");
});

$("stopBtn").addEventListener("click", () => {
    performPowerAction("stop");
});

$("refreshLogsBtn").addEventListener("click", refreshLogs);

$("createServerForm").addEventListener("submit", createServer);

$("newServerGame").addEventListener("change", handleGameChange);

$("cancelCreateBtn").addEventListener(
    "click",
    closeCreateDialog
);

// ==========================================
// INITIALIZATION
// ==========================================

function initialize() {
    updateAccountUI();
    renderServers();
    openHome();

    console.log("BlockHost frontend initialized.");
    console.log("API wrapper:", typeof BlockHostAPI);
    console.log("DEMO MODE: enabled. No real servers can be created.");
}

initialize();
