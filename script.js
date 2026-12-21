const STORAGE_KEY = 'BlockHost_Permanent_Storage';
const SESSION_KEY = 'BlockHost_Active_Session';

const defaultData = {
    siteName: "BlockHost",
    siteLogo: "https://placehold.co",
    primaryColor: "#10b981",
    bgColor: "#090d16",
    users: [
        { id: 1, username: "Admin", email: "admin@blockhost.com", password: "admin123", role: "admin" }
    ],
    userServers: [],
    games: [
        { id: 101, name: "Minecraft", icon: "https://placehold.co" },
        { id: 102, name: "Palworld", icon: "https://placehold.co" }
    ],
    plans: [
        { id: 1, gameId: 101, name: "Grass Block (Starter)", price: "3.99", features: ["2 GB DDR5 RAM", "Ideal for Vanilla & Plugins", "NVMe SSD Storage", "DDoS Protection Included"] },
        { id: 2, gameId: 101, name: "Diamond (Modpacks)", price: "9.99", features: ["6 GB DDR5 RAM", "Built for All The Mods & Forge", "1-Click Modpack Installer", "Daily Automated Backups"] },
        { id: 3, gameId: 101, name: "Netherite (Network)", price: "19.99", features: ["16 GB DDR5 RAM", "Ryzen 9 7950X Dedicated Cores", "Unlimited Player Slots", "Dedicated IPv4 Address"] },
        { id: 4, gameId: 102, name: "Palworld Community", price: "14.99", features: ["16 GB DDR5 RAM", "Up to 32 Players", "Instant Deployment", "Automatic Game Updates"] }
    ],
    logs: [
        { time: new Date().toLocaleTimeString(), text: "System initialized with permanent storage." }
    ]
};

function loadAppData() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (!saved) return JSON.parse(JSON.stringify(defaultData));
        const parsed = JSON.parse(saved);
        return { ...defaultData, ...parsed };
    } catch (e) {
        return JSON.parse(JSON.stringify(defaultData));
    }
}

let appData = loadAppData();
let currentUser = JSON.parse(localStorage.getItem(SESSION_KEY)) || null;
let selectedPublicGameId = 'all';
let isSignUpMode = false;

if (currentUser) {
    const freshUser = appData.users.find(u => u.id === currentUser.id);
    if (freshUser) {
        currentUser = freshUser;
        localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
    } else {
        currentUser = null;
        localStorage.removeItem(SESSION_KEY);
    }
}

function saveData() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
}

function addLog(message) {
    const time = new Date().toLocaleTimeString();
    appData.logs.unshift({ time, text: message });
    if (appData.logs.length > 30) appData.logs.pop();
    saveData();
    renderLogs();
}

function renderHeaderAuth() {
    const authArea = document.getElementById('header-auth-area');
    if (!currentUser) {
        authArea.innerHTML = `
            <button class="btn btn-outline" onclick="openAuthModal(false)">Sign In</button>
            <button class="btn" onclick="openAuthModal(true)">Sign Up</button>
        `;
    } else {
        const myServersCount = appData.userServers.filter(s => s.userId === currentUser.id).length;
        const adminTabHtml = currentUser.role === 'admin' ? `<button class="btn" onclick="openAdminPanel()">⚙️ Admin Panel</button>` : '';
        authArea.innerHTML = `
            <button class="btn btn-outline" onclick="openAccountModal()">👤 ${currentUser.username}</button>
            <button class="btn btn-outline" onclick="openMyServers()">🖥️ My Servers (${myServersCount})</button>
            ${adminTabHtml}
            <button class="btn btn-outline" onclick="logout()">Logout</button>
        `;
    }
    document.getElementById('stat-user-count').innerText = appData.users.length;
    document.getElementById('stat-server-count').innerText = appData.userServers.length;
}

function openAuthModal(signUp = false) {
    isSignUpMode = signUp;
    updateAuthModalUI();
    document.getElementById('auth-error').style.display = 'none';
    document.getElementById('auth-modal').style.display = 'flex';
}

function closeAuthModal() { document.getElementById('auth-modal').style.display = 'none'; }
function toggleAuthMode() { isSignUpMode = !isSignUpMode; updateAuthModalUI(); }

function updateAuthModalUI() {
    document.getElementById('auth-title').innerText = isSignUpMode ? "Create Account" : "Sign In";
    document.getElementById('auth-subtitle').innerText = isSignUpMode ? "Sign up to deploy and manage your game servers." : "Welcome back! Log in to access your servers.";
    document.getElementById('auth-name-group').style.display = isSignUpMode ? "block" : "none";
    document.getElementById('auth-submit-btn').innerText = isSignUpMode ? "Sign Up" : "Sign In";
    document.getElementById('auth-switch-text').innerText = isSignUpMode ? "Already have an account?" : "Don't have an account?";
    document.getElementById('auth-switch-link').innerText = isSignUpMode ? "Sign In" : "Sign Up";
}

function handleAuthSubmit() {
    const username = document.getElementById('auth-username').value.trim();
    const email = document.getElementById('auth-email').value.trim().toLowerCase();
    const password = document.getElementById('auth-password').value.trim();
    const errorEl = document.getElementById('auth-error');

    if (!email || !password || (isSignUpMode && !username)) {
        errorEl.innerText = "Please fill in all required fields.";
        errorEl.style.display = 'block';
        return;
    }

    if (isSignUpMode) {
        if (appData.users.some(u => u.email === email)) {
            errorEl.innerText = "An account with this email already exists.";
            errorEl.style.display = 'block';
            return;
        }
        const newUser = { id: Date.now(), username, email, password, role: "user" };
        appData.users.push(newUser);
        saveData();
        currentUser = newUser;
        localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
        addLog(`New user registered & saved: ${username} (${email}).`);
        renderUsers();
    } else {
        const user = appData.users.find(u => u.email === email && u.password === password);
        if (!user) {
            errorEl.innerText = "Invalid email or password.";
            errorEl.style.display = 'block';
            return;
        }
        currentUser = user;
        localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
        addLog(`User logged in: ${user.username} [${user.role.toUpperCase()}].`);
    }

    closeAuthModal();
    renderHeaderAuth();
    document.getElementById('auth-username').value = '';
    document.getElementById('auth-email').value = '';
    document.getElementById('auth-password').value = '';
}

function logout() {
    if (currentUser) addLog(`User logged out: ${currentUser.username}.`);
    currentUser = null;
    localStorage.removeItem(SESSION_KEY);
    renderHeaderAuth();
    showHomeSection();
    exitAdmin();
}

function openAccountModal() {
    if (!currentUser) return;
    document.getElementById('acc-email').value = currentUser.email;
    document.getElementById('acc-username').value = currentUser.username;
    document.getElementById('acc-old-password').value = '';
    document.getElementById('acc-new-password').value = '';
    document.getElementById('acc-msg').style.display = 'none';
    document.getElementById('account-modal').style.display = 'flex';
}

function closeAccountModal() { document.getElementById('account-modal').style.display = 'none'; }

function saveAccountChanges() {
    if (!currentUser) return;
    const newUsername = document.getElementById('acc-username').value.trim();
    const oldPass = document.getElementById('acc-old-password').value.trim();
    const newPass = document.getElementById('acc-new-password').value.trim();
    const msgEl = document.getElementById('acc-msg');

    const userRecord = appData.users.find(u => u.id === currentUser.id);
    if (!userRecord) return;

    if (!newUsername) {
        msgEl.style.color = 'var(--danger)';
        msgEl.innerText = "Username cannot be empty.";
        msgEl.style.display = 'block';
        return;
    }

    if (oldPass !== userRecord.password) {
        msgEl.style.color = 'var(--danger)';
        msgEl.innerText = "Current password is incorrect.";
        msgEl.style.display = 'block';
        return;
    }

    userRecord.username = newUsername;
    if (newPass) {
        if (newPass.length < 4) {
            msgEl.style.color = 'var(--danger)';
            msgEl.innerText = "New password must be at least 4 characters.";
            msgEl.style.display = 'block';
            return;
        }
        userRecord.password = newPass;
    }

    currentUser = userRecord;
    saveData();
    localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
    renderHeaderAuth();
    renderUsers();
    addLog(`Account updated for ${currentUser.email}${newPass ? ' (password changed)' : ''}.`);

    msgEl.style.color = 'var(--primary)';
    msgEl.innerText = "Account changes saved permanently!";
    msgEl.style.display = 'block';
}
function openMyServers() {
    if (!currentUser) { openAuthModal(false); return; }
    document.getElementById('storefront-content').style.display = 'none';
    document.getElementById('my-servers-view').style.display = 'block';
    renderUserServers();
}

function showHomeSection() {
    document.getElementById('my-servers-view').style.display = 'none';
    document.getElementById('storefront-content').style.display = 'block';
}

function orderPlan(planId) {
    if (!currentUser) { openAuthModal(false); return; }
    const plan = appData.plans.find(p => p.id === planId);
    if (!plan) return;
    const game = appData.games.find(g => g.id === plan.gameId);
    const gameName = game ? game.name : "Game Server";

    const randomPort = Math.floor(25565 + Math.random() * 4000);
    const randomNode = Math.floor(10 + Math.random() * 89);

    appData.userServers.push({
        id: Date.now(),
        userId: currentUser.id,
        gameName: gameName,
        planName: plan.name,
        price: plan.price,
        ip: `de-fra${randomNode}.blockhost.gg:${randomPort}`,
        status: "Online"
    });

    saveData();
    renderHeaderAuth();
    addLog(`User ${currentUser.username} deployed "${plan.name}" (${gameName}).`);
    openMyServers();
}

function renderUserServers() {
    const grid = document.getElementById('user-servers-grid');
    const myServers = appData.userServers.filter(s => s.userId === currentUser.id);

    if (myServers.length === 0) {
        grid.innerHTML = `
            <div class="card" style="grid-column: 1/-1; text-align: center; padding: 3rem;">
                <h3 style="margin-bottom: 0.5rem;">You don't have any servers yet</h3>
                <p style="color: var(--text-muted); margin-bottom: 1.5rem;">Choose a game and plan from our store to deploy your first server in 60 seconds.</p>
                <button class="btn" onclick="showHomeSection()">Browse Server Plans</button>
            </div>
        `;
        return;
    }

    grid.innerHTML = myServers.map(srv => `
        <div class="plan-card">
            <div>
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.8rem;">
                    <span class="plan-badge" style="margin: 0;">${srv.gameName}</span>
                    <span class="status-tag ${srv.status === 'Online' ? 'status-online' : 'status-offline'}">● ${srv.status}</span>
                </div>
                <div class="plan-name">${srv.planName}</div>
                <div style="color: var(--text-muted); font-size: 0.85rem;">${srv.price} € / month</div>
                <div class="server-ip-box">
                    <span>${srv.ip}</span>
                    <button class="btn btn-outline btn-sm" onclick="navigator.clipboard.writeText('${srv.ip}'); alert('IP copied!')">Copy</button>
                </div>
            </div>
            <div style="display: flex; gap: 0.6rem; margin-top: 1rem;">
                <button class="btn" style="flex: 1;" onclick="toggleServerPower(${srv.id})">
                    ${srv.status === 'Online' ? 'Stop Server' : 'Start Server'}
                </button>
                <button class="btn btn-danger" onclick="cancelServer(${srv.id})">Cancel</button>
            </div>
        </div>
    `).join('');
}

function toggleServerPower(serverId) {
    const srv = appData.userServers.find(s => s.id === serverId);
    if (!srv) return;
    srv.status = srv.status === 'Online' ? 'Offline' : 'Online';
    saveData();
    renderUserServers();
    addLog(`Server ${srv.ip} switched to ${srv.status} by ${currentUser.username}.`);
}

function cancelServer(serverId) {
    if (!confirm("Are you sure you want to cancel and delete this server?")) return;
    appData.userServers = appData.userServers.filter(s => s.id !== serverId);
    saveData();
    renderHeaderAuth();
    renderUserServers();
    addLog(`User ${currentUser.username} cancelled a server.`);
}

function openAdminPanel() {
    if (!currentUser || currentUser.role !== 'admin') { alert("Access Denied: Admin privileges required."); return; }
    window.location.hash = '#/admin';
    showAdminView();
}

function checkRoute() {
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    if (path.endsWith('/admin') || hash === '#/admin' || hash === '#admin') {
        if (currentUser && currentUser.role === 'admin') showAdminView();
        else { exitAdmin(); openAuthModal(false); }
    } else {
        showPublicView();
    }
}

function showAdminView() {
    document.getElementById('public-view').style.display = 'none';
    document.getElementById('admin-view').style.display = 'grid';
    renderUsers();
}

function showPublicView() {
    document.getElementById('admin-view').style.display = 'none';
    document.getElementById('public-view').style.display = 'block';
}

function exitAdmin() {
    if (window.location.hash.includes('admin')) history.pushState("", document.title, window.location.pathname + window.location.search);
    showPublicView();
}

window.addEventListener('hashchange', checkRoute);

function switchTab(tabName, element) {
    document.querySelectorAll('.admin-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
    document.getElementById('tab-' + tabName).classList.add('active');
    element.classList.add('active');
}

function applySettings() {
    document.getElementById('site-name').innerText = appData.siteName;
    document.getElementById('footer-site-name').innerText = appData.siteName;
    document.title = appData.siteName + " - Minecraft & Game Hosting";
    document.getElementById('site-logo').src = appData.siteLogo || "https://placehold.co";
    document.documentElement.style.setProperty('--primary', appData.primaryColor);
    document.documentElement.style.setProperty('--bg-dark', appData.bgColor);
}

function saveGeneralSettings() {
    appData.siteName = document.getElementById('input-site-name').value || "BlockHost";
    appData.siteLogo = document.getElementById('input-site-logo').value;
    appData.primaryColor = document.getElementById('input-primary-color').value;
    appData.bgColor = document.getElementById('input-bg-color').value;
    saveData();
    applySettings();
    addLog(`General Settings saved permanently (Brand: ${appData.siteName}).`);
    alert("Settings saved permanently!");
}

function exportBackup() {
    const blob = new Blob([JSON.stringify(appData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${appData.siteName.toLowerCase()}-backup.json`;
    a.click();
    URL.revokeObjectURL(url);
    addLog("Full system backup exported.");
}

function importBackup(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const imported = JSON.parse(e.target.result);
            if (!imported.users || !imported.games || !imported.plans) {
                alert("Invalid backup file!");
                return;
            }
            appData = imported;
            saveData();
            init();
            addLog("Backup restored successfully!");
            alert("Backup restored successfully!");
        } catch (err) {
            alert("Error reading backup file.");
        }
    };
    reader.readAsText(file);
}

function renderUsers() {
    const userList = document.getElementById('admin-user-list');
    userList.innerHTML = appData.users.map(user => {
        const isSelf = currentUser && currentUser.id === user.id;
        const serverCount = appData.userServers.filter(s => s.userId === user.id).length;
        const actions = isSelf 
            ? `<span style="color: var(--text-muted); font-size: 0.85rem;">(Current Session)</span>`
            : `<div style="display: flex; gap: 0.5rem;">
                 <button class="btn btn-outline btn-sm" onclick="toggleUserRole(${user.id})">${user.role === 'admin' ? 'Demote' : 'Make Admin'}</button>
                 <button class="btn btn-danger btn-sm" onclick="deleteUser(${user.id})">Delete</button>
               </div>`;
        return `
            <div class="admin-list-item">
                <div>
                    <strong>${user.username}</strong>
                    <span class="role-badge ${user.role === 'admin' ? 'role-admin' : 'role-user'}">${user.role}</span>
                    <div style="font-size: 0.85rem; color: var(--text-muted);">${user.email} • Active Servers: ${serverCount}</div>
                </div>
                <div>${actions}</div>
            </div>
        `;
    }).join('');
}

function toggleUserRole(userId) {
    const user = appData.users.find(u => u.id === userId);
    if (!user) return;
    user.role = user.role === 'admin' ? 'user' : 'admin';
    saveData();
    renderUsers();
    addLog(`Changed role of "${user.username}" to ${user.role.toUpperCase()}.`);
}

function deleteUser(userId) {
    const user = appData.users.find(u => u.id === userId);
    if (!user || !confirm(`Delete account "${user.username}" permanently?`)) return;
    appData.users = appData.users.filter(u => u.id !== userId);
    appData.userServers = appData.userServers.filter(s => s.userId !== userId);
    saveData();
    renderHeaderAuth();
    renderUsers();
    addLog(`Deleted user account: "${user.username}".`);
}
function renderGames() {
    const publicSelector = document.getElementById('public-game-selector');
    const adminGameList = document.getElementById('admin-game-list');
    const planGameSelect = document.getElementById('plan-game-select');

    publicSelector.innerHTML = `<button class="game-pill ${selectedPublicGameId === 'all' ? 'active' : ''}" onclick="filterPublicPlans('all')">All Games</button>`;
    adminGameList.innerHTML = '';
    planGameSelect.innerHTML = '';

    appData.games.forEach(game => {
        publicSelector.innerHTML += `
            <button class="game-pill ${selectedPublicGameId === game.id ? 'active' : ''}" onclick="filterPublicPlans(${game.id})">
                <img src="${game.icon}" alt="${game.name}"> ${game.name}
            </button>
        `;
        adminGameList.innerHTML += `
            <div class="admin-list-item">
                <div class="game-info-row"><img src="${game.icon}" alt="${game.name}"><strong>${game.name}</strong></div>
                <button class="btn btn-danger" onclick="deleteGame(${game.id})">Delete</button>
            </div>
        `;
        planGameSelect.innerHTML += `<option value="${game.id}">${game.name}</option>`;
    });
    document.getElementById('stat-game-count').innerText = appData.games.length;
}

function addGame() {
    const name = document.getElementById('game-name').value.trim();
    let icon = document.getElementById('game-icon').value.trim();
    if (!name) { alert("Please enter a game name!"); return; }
    if (!icon) icon = `https://placehold.co{name.substring(0, 2).toUpperCase()}`;

    appData.games.push({ id: Date.now(), name, icon });
    saveData();
    renderGames();
    addLog(`Added new game: "${name}".`);
    document.getElementById('game-name').value = '';
    document.getElementById('game-icon').value = '';
}

function deleteGame(id) {
    const game = appData.games.find(g => g.id === id);
    appData.games = appData.games.filter(g => g.id !== id);
    if (selectedPublicGameId === id) selectedPublicGameId = 'all';
    saveData();
    renderGames();
    renderPlans();
    if (game) addLog(`Deleted game: "${game.name}".`);
}

function filterPublicPlans(gameId) {
    selectedPublicGameId = gameId;
    renderGames();
    renderPlans();
}

function renderPlans() {
    const publicGrid = document.getElementById('public-pricing-grid');
    const adminList = document.getElementById('admin-plan-list');
    publicGrid.innerHTML = '';
    adminList.innerHTML = '';

    const visiblePlans = selectedPublicGameId === 'all' ? appData.plans : appData.plans.filter(p => p.gameId === selectedPublicGameId);
    if (visiblePlans.length === 0) {
        publicGrid.innerHTML = `<p style="color: var(--text-muted); text-align: center; grid-column: 1/-1;">No hosting plans available for this game yet.</p>`;
    }

    visiblePlans.forEach(plan => {
        const game = appData.games.find(g => g.id === plan.gameId);
        const gameName = game ? game.name : "Game Server";
        const featuresHtml = plan.features.map(f => `<li>${f.trim()}</li>`).join('');
        publicGrid.innerHTML += `
            <div class="plan-card">
                <div>
                    <span class="plan-badge">${gameName}</span>
                    <div class="plan-name">${plan.name}</div>
                    <div class="plan-price">${plan.price} € <span>/ month</span></div>
                    <ul class="plan-features">${featuresHtml}</ul>
                </div>
                <button class="btn" style="width: 100%;" onclick="orderPlan(${plan.id})">Deploy Server</button>
            </div>
        `;
    });

    appData.plans.forEach(plan => {
        const game = appData.games.find(g => g.id === plan.gameId);
        const gameName = game ? game.name : "Unknown Game";
        adminList.innerHTML += `
            <div class="admin-list-item">
                <div>
                    <span style="color: var(--primary); font-size: 0.85rem; font-weight: bold;">[${gameName}]</span>
                    <strong>${plan.name}</strong> – ${plan.price} € / month
                    <div style="font-size: 0.85rem; color: var(--text-muted);">${plan.features.join(', ')}</div>
                </div>
                <button class="btn btn-danger" onclick="deletePlan(${plan.id})">Delete</button>
            </div>
        `;
    });
    document.getElementById('stat-plan-count').innerText = appData.plans.length;
}

function addPlan() {
    const gameId = parseInt(document.getElementById('plan-game-select').value);
    const name = document.getElementById('plan-name').value.trim();
    const price = document.getElementById('plan-price').value.trim();
    const featuresRaw = document.getElementById('plan-features').value.trim();

    if (!gameId) { alert("Please add a game under 'Games' first!"); return; }
    if (!name || !price || !featuresRaw) { alert("Please fill in all fields!"); return; }

    const newPlan = { id: Date.now(), gameId, name, price: parseFloat(price).toFixed(2), features: featuresRaw.split(',') };
    appData.plans.push(newPlan);
    saveData();
    renderPlans();

    const game = appData.games.find(g => g.id === gameId);
    addLog(`Created plan for ${game ? game.name : 'Game'}: "${name}" (${newPlan.price} €).`);
    document.getElementById('plan-name').value = '';
    document.getElementById('plan-price').value = '';
    document.getElementById('plan-features').value = '';
}

function deletePlan(id) {
    const plan = appData.plans.find(p => p.id === id);
    appData.plans = appData.plans.filter(p => p.id !== id);
    saveData();
    renderPlans();
    if (plan) addLog(`Deleted plan: "${plan.name}".`);
}

function renderLogs() {
    document.getElementById('log-container').innerHTML = appData.logs.map(log => 
        `<li><span class="log-time">[${log.time}]</span> ${log.text}</li>`
    ).join('');
}

function init() {
    applySettings();
    renderHeaderAuth();
    renderGames();
    renderPlans();
    renderUsers();
    renderLogs();

    document.getElementById('input-site-name').value = appData.siteName;
    document.getElementById('input-site-logo').value = appData.siteLogo;
    document.getElementById('input-primary-color').value = appData.primaryColor;
    document.getElementById('input-bg-color').value = appData.bgColor;

    checkRoute();
}

init();
