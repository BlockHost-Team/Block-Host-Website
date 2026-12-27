
const crypto = require("crypto");

const NODE_URL = process.env.BLOCKHOST_NODE_URL;
const NODE_TOKEN = process.env.NODE_AGENT_TOKEN;

if (!NODE_URL || !NODE_TOKEN) {
    throw new Error("Missing BlockHost node configuration");
}

async function nodeRequest(endpoint, method = "GET", body = null) {
    const response = await fetch(`${NODE_URL}${endpoint}`, {
        method,
        headers: {
            "Authorization": `Bearer ${NODE_TOKEN}`,
            "Content-Type": "application/json"
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10000)
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.error || `Node returned ${response.status}`);
    }

    return data;
}

async function getNodeHealth() {
    return nodeRequest("/api/health");
}

async function getNodeMetrics() {
    return nodeRequest("/api/metrics");
}

async function getServers() {
    return nodeRequest("/api/servers");
}

async function createServer(name, memoryMb, eulaAccepted) {
    return nodeRequest("/api/servers", "POST", {
        name,
        memoryMb,
        eulaAccepted
    });
}

async function startServer(id) {
    return nodeRequest(
        `/api/servers/${encodeURIComponent(id)}/start`,
        "POST"
    );
}

async function stopServer(id) {
    return nodeRequest(
        `/api/servers/${encodeURIComponent(id)}/stop`,
        "POST"
    );
}

async function getServerLogs(id) {
    return nodeRequest(
        `/api/servers/${encodeURIComponent(id)}/logs`
    );
}

module.exports = {
    getNodeHealth,
    getNodeMetrics,
    getServers,
    createServer,
    startServer,
    stopServer,
    getServerLogs
};
