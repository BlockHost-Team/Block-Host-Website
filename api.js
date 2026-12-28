
const BlockHostAPI = (() => {
    const API_URL = "https://blockhost-api.onrender.com";

    let sessionToken = null;

    async function request(endpoint, options = {}) {
        const headers = {
            "Content-Type": "application/json",
            ...(options.headers || {})
        };

        if (sessionToken) {
            headers.Authorization = `Bearer ${sessionToken}`;
        }

        const response = await fetch(`${API_URL}${endpoint}`, {
            ...options,
            headers
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.error || "API request failed");
        }

        return data;
    }

    async function login(username, password) {
        const result = await request("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ username, password })
        });

        sessionToken = result.token;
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
            await request("/api/auth/logout", {
                method: "POST"
            });
        } finally {
            sessionToken = null;
        }
    }

    async function dashboard() {
        return request("/api/dashboard");
    }

    async function createServer(name, memoryMb, eulaAccepted) {
        return request("/api/servers", {
            method: "POST",
            body: JSON.stringify({
                name,
                memoryMb,
                eulaAccepted
            })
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
        return request(`/api/dashboard/servers/${encodeURIComponent(id)}/logs`);
    }

    return {
        login,
        register,
        logout,
        dashboard,
        createServer,
        startServer,
        stopServer,
        serverLogs
    };
})();
