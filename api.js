
"use strict";

const BlockHostAPI = (() => {
    const API_URL = "https://blockhost-api.onrender.com";
    const REQUEST_TIMEOUT = 45000;

    let sessionToken = null;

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
                    "Die Anfrage hat zu lange gedauert. Bitte versuche es erneut."
                );
            }

            if (error instanceof TypeError) {
                throw new Error(
                    "Der BlockHost-Server ist momentan nicht erreichbar. Bitte versuche es erneut."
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
            throw new Error("Der Server hat kein Login-Token zurückgegeben.");
        }

        sessionToken = result.token;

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
            window.dispatchEvent(new Event("blockhost:logout"));
        }
    }

    async function dashboard() {
        return request("/api/dashboard");
    }

    async function createServer(name, memoryMb, eulaAccepted) {
        return request("/api/servers", {
            method: "POST",
            body: JSON.stringify({ name, memoryMb, eulaAccepted })
        });
    }

    async function startServer(id) {
        return request(`/api/servers/${encodeURIComponent(id)}/start`, {
            method: "POST"
        });
    }

    async function stopServer(id) {
        return request(`/api/servers/${encodeURIComponent(id)}/stop`, {
            method: "POST"
        });
    }

    async function serverLogs(id) {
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
