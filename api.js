
"use strict";

const BlockHostAPI = (() => {
    const API_URL = "https://blockhost-api.onrender.com";
    const REQUEST_TIMEOUT = 45000;
    const DEMO_MODE = true;
    const STORAGE_PREFIX = "blockhost_demo_servers_";

    let sessionToken = null;
    let currentUsername = null;

    function storageKey() {
        const username = String(currentUsername || "guest")
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "");

        return STORAGE_PREFIX + username;
    }

    function readDemoServers() {
        try {
            const saved = localStorage.getItem(storageKey());
            const parsed = saved ? JSON.parse(saved) : [];

            return Array.isArray(parsed) ? parsed : [];
        } catch (error) {
            console.error("Could not read demo servers:", error);
            return [];
        }
    }

    function saveDemoServers(servers) {
        try {
            localStorage.setItem(storageKey(), JSON.stringify(servers));
        } catch (error) {
            throw new Error(
                "Demo servers could not be saved in this browser."
            );
        }
    }

    async function request(endpoint, options = {}) {
        const controller = new AbortController();

        const timeout = setTimeout(
            () => controller.abort(),
            REQUEST_TIMEOUT
        );

        const headers = {
            "Content-Type": "application/json",
            ...(options.headers || {})
        };

        if (sessionToken) {
            headers.Authorization = `Bearer ${sessionToken}`;
        }

        try {
            const response = await fetch(`${API_URL}${endpoint}`, {
                ...options,
                headers,
                signal: controller.signal
            });

            const data = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(
                    data.error || `Server error (${response.status})`
                );
            }

            return data;
        } catch (error) {
            if (error.name === "AbortError") {
                throw new Error(
                    "The request took too long. Please try again."
                );
            }

            if (error instanceof TypeError) {
                throw new Error(
                    "The BlockHost server is currently unavailable."
                );
            }

            throw error;
        } finally {
            clearTimeout(timeout);
        }
    }

    async function login(username, password) {
        const result = await request("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ username, password })
        });

        if (!result.token) {
            throw new Error("The server did not return a login token.");
        }

        sessionToken = result.token;
        currentUsername = result.user.username;

        window.dispatchEvent(new Event("blockhost:login"));

        return result.user;
    }

    async function register(username, password) {
        return request("/api/auth/register", {
            method: "POST",
            body: JSON.stringify({ username, password })
        });
    }

    async function logout() {
        try {
            if (sessionToken) {
                await request("/api/auth/logout", {
                    method: "POST"
                });
            }
        } finally {
            sessionToken = null;
            currentUsername = null;

            window.dispatchEvent(new Event("blockhost:logout"));
        }
    }

    async function dashboard() {
        if (DEMO_MODE) {
            return {
                servers: readDemoServers(),
                demoMode: true,
                nodeAvailable: false
            };
        }

        return request("/api/dashboard");
    }

    async function availablePlans(game) {
        if (!["minecraft", "rust"].includes(game)) {
            throw new Error("Please select Minecraft or Rust.");
        }

        const result = await request(
            `/api/plans?game=${encodeURIComponent(game)}`
        );

        return {
            plans: Array.isArray(result.plans) ? result.plans : []
        };
    }

    async function createServer(name, game, plan, eulaAccepted) {
        if (DEMO_MODE) {
            if (!currentUsername) {
                throw new Error("Please log in first.");
            }

            if (!["minecraft", "rust"].includes(game)) {
                throw new Error("Invalid game selection.");
            }

            if (!plan || String(plan.game) !== game) {
                throw new Error("Please select a valid plan.");
            }

            if (
                game === "minecraft" &&
                eulaAccepted !== true
            ) {
                throw new Error("You must accept the Minecraft EULA.");
            }

            const server = {
                id: `demo-${Date.now()}-${Math.random()
                    .toString(36)
                    .slice(2, 8)}`,
                name,
                game,
                planId: String(plan.id),
                planName: plan.name,
                priceCents: Number(plan.price_cents),
                memoryMb: Number(plan.memory_mb),
                storageGb: Number(plan.storage_gb),
                status: "offline",
                demo: true,
                createdAt: new Date().toISOString()
            };

            const servers = readDemoServers();
            servers.push(server);
            saveDemoServers(servers);

            return {
                success: true,
                demo: true,
                server,
                message: "Demo entry created locally. No real server exists."
            };
        }

        throw new Error(
            "Real server creation is currently disabled."
        );
    }

    async function startServer(id) {
        if (DEMO_MODE) {
            throw new Error(
                "This is a demo server. No real server can be started."
            );
        }

        return request(`/api/servers/${encodeURIComponent(id)}/start`, {
            method: "POST"
        });
    }

    async function stopServer(id) {
        if (DEMO_MODE) {
            throw new Error(
                "This is a demo server. No real server can be stopped."
            );
        }

        return request(`/api/servers/${encodeURIComponent(id)}/stop`, {
            method: "POST"
        });
    }

    async function serverLogs(id) {
        if (DEMO_MODE) {
            return {
                demo: true,
                logs: [
                    "[BlockHost Demo] This is a simulated server entry.",
                    "[BlockHost Demo] No game server process is running.",
                    "[BlockHost Demo] No node is connected.",
                    "[BlockHost Demo] Real server features will be available later."
                ]
            };
        }

        return request(`/api/servers/${encodeURIComponent(id)}/logs`);
    }

    // ADMIN API

    async function adminMe() {
        return request("/api/admin/me");
    }

    async function adminStats() {
        return request("/api/admin/stats");
    }

    async function adminPlans() {
        return request("/api/admin/plans");
    }

    async function adminCreatePlan(plan) {
        return request("/api/admin/plans", {
            method: "POST",
            body: JSON.stringify(plan)
        });
    }

    async function adminUpdatePlan(id, plan) {
        return request(`/api/admin/plans/${encodeURIComponent(id)}`, {
            method: "PUT",
            body: JSON.stringify(plan)
        });
    }

    async function adminDeletePlan(id) {
        return request(`/api/admin/plans/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });
    }

    async function adminPromos() {
        return request("/api/admin/promos");
    }

    async function adminCreatePromo(promo) {
        return request("/api/admin/promos", {
            method: "POST",
            body: JSON.stringify(promo)
        });
    }

    async function adminUpdatePromo(id, promo) {
        return request(`/api/admin/promos/${encodeURIComponent(id)}`, {
            method: "PUT",
            body: JSON.stringify(promo)
        });
    }

    async function adminDeletePromo(id) {
        return request(`/api/admin/promos/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });
    }

    async function adminSettings() {
        return request("/api/admin/settings");
    }

    async function adminSaveSettings(settings) {
        return request("/api/admin/settings", {
            method: "PUT",
            body: JSON.stringify(settings)
        });
    }

    async function adminChangePassword(data) {
        return request("/api/admin/change-admin-password", {
            method: "POST",
            body: JSON.stringify(data)
        });
    }

    return {
        login,
        register,
        logout,
        dashboard,
        availablePlans,
        createServer,
        startServer,
        stopServer,
        serverLogs,

        adminMe,
        adminStats,
        adminPlans,
        adminCreatePlan,
        adminUpdatePlan,
        adminDeletePlan,
        adminPromos,
        adminCreatePromo,
        adminUpdatePromo,
        adminDeletePromo,
        adminSettings,
        adminSaveSettings,
        adminChangePassword
    };
})();
