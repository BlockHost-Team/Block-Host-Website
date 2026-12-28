
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const auth = require("./auth");
const nodeManager = require("./nodeManager");

const {
    registerOwnership,
    ownsServer
} = require("./serverAccess");

const app = express();
const PORT = process.env.PORT || 3000;

// Trust Render's reverse proxy
app.set("trust proxy", 1);

// Security middleware
app.use(helmet());
app.use(express.json({ limit: "20kb" }));

// CORS CONFIGURATION
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        callback(new Error("Origin not allowed"));
    }
}));

// RATE LIMITING
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false
});

app.use("/api", apiLimiter);

// AUTHENTICATION
app.use("/api/auth", auth.router);

// HEALTH CHECK
app.get("/api/health", (req, res) => {
    res.json({
        status: "online",
        service: "BlockHost API"
    });
});

// NODE STATUS
app.get("/api/node/health", auth.authenticate, async (req, res) => {
    if (!nodeManager.nodeAvailable) {
        return res.status(503).json({
            error: "No Minecraft node configured"
        });
    }

    try {
        res.json(await nodeManager.getNodeHealth());
    } catch (error) {
        console.error("Node health error:", error);
        res.status(503).json({ error: "Node unavailable" });
    }
});

app.get("/api/node/metrics", auth.authenticate, async (req, res) => {
    if (!nodeManager.nodeAvailable) {
        return res.status(503).json({
            error: "No Minecraft node configured"
        });
    }

    try {
        res.json(await nodeManager.getNodeMetrics());
    } catch (error) {
        console.error("Node metrics error:", error);
        res.status(503).json({ error: "Node unavailable" });
    }
});

// USER DASHBOARD
app.get("/api/dashboard", auth.authenticate, async (req, res) => {
    if (!nodeManager.nodeAvailable) {
        return res.json({
            servers: [],
            nodeAvailable: false,
            message: "No Minecraft nodes are configured yet."
        });
    }

    try {
        const servers = await nodeManager.getServers();

        const ownedServers = servers.filter(server =>
            ownsServer(server.id, req.user.id)
        );

        res.json({
            servers: ownedServers,
            nodeAvailable: true
        });
    } catch (error) {
        console.error("Dashboard error:", error);

        res.status(500).json({
            error: "Could not load dashboard"
        });
    }
});

// CREATE SERVER
app.post("/api/servers", auth.authenticate, async (req, res) => {
    if (!nodeManager.nodeAvailable) {
        return res.status(503).json({
            error: "Minecraft server creation is currently unavailable. No nodes are configured."
        });
    }

    try {
        const { name, memoryMb, eulaAccepted } = req.body;

        if (
            typeof name !== "string" ||
            !/^[a-zA-Z0-9_-]{3,24}$/.test(name)
        ) {
            return res.status(400).json({
                error: "Server name must be 3–24 letters, numbers, _ or -"
            });
        }

        if (
            !Number.isInteger(memoryMb) ||
            memoryMb < 1024 ||
            memoryMb > 4096
        ) {
            return res.status(400).json({
                error: "Invalid memory allocation"
            });
        }

        if (eulaAccepted !== true) {
            return res.status(400).json({
                error: "Minecraft EULA acceptance is required"
            });
        }

        const result = await nodeManager.createServer(
            name,
            memoryMb,
            true
        );

        const server = result.server || result;

        if (!server.id) {
            throw new Error("Node did not return a server ID");
        }

        registerOwnership(server.id, req.user.id);

        res.status(201).json({ server });

    } catch (error) {
        console.error("Create server error:", error);

        res.status(500).json({
            error: error.message || "Could not create server"
        });
    }
});

// OWNERSHIP CHECK
async function checkOwnership(req, res, next) {
    try {
        const serverId = req.params.id;

        if (!ownsServer(serverId, req.user.id)) {
            return res.status(404).json({
                error: "Server not found"
            });
        }

        next();

    } catch (error) {
        res.status(500).json({
            error: "Ownership check failed"
        });
    }
}

// START SERVER
app.post(
    "/api/servers/:id/start",
    auth.authenticate,
    checkOwnership,
    async (req, res) => {
        if (!nodeManager.nodeAvailable) {
            return res.status(503).json({
                error: "No Minecraft node configured"
            });
        }

        try {
            const result = await nodeManager.startServer(req.params.id);
            res.json(result);

        } catch (error) {
            console.error("Start server error:", error);

            res.status(500).json({
                error: "Could not start server"
            });
        }
    }
);

// STOP SERVER
app.post(
    "/api/servers/:id/stop",
    auth.authenticate,
    checkOwnership,
    async (req, res) => {
        if (!nodeManager.nodeAvailable) {
            return res.status(503).json({
                error: "No Minecraft node configured"
            });
        }

        try {
            const result = await nodeManager.stopServer(req.params.id);
            res.json(result);

        } catch (error) {
            console.error("Stop server error:", error);

            res.status(500).json({
                error: "Could not stop server"
            });
        }
    }
);

// SERVER LOGS
app.get(
    "/api/dashboard/servers/:id/logs",
    auth.authenticate,
    checkOwnership,
    async (req, res) => {
        if (!nodeManager.nodeAvailable) {
            return res.status(503).json({
                error: "No Minecraft node configured"
            });
        }

        try {
            const logs = await nodeManager.getServerLogs(req.params.id);
            res.json(logs);

        } catch (error) {
            console.error("Server logs error:", error);

            res.status(500).json({
                error: "Could not retrieve server logs"
            });
        }
    }
);

// UNKNOWN ROUTE
app.use((req, res) => {
    res.status(404).json({
        error: "API endpoint not found"
    });
});

// ERROR HANDLER
app.use((error, req, res, next) => {
    console.error("API error:", error.message);

    res.status(500).json({
        error: "Internal server error"
    });
});

// START SERVER
app.listen(PORT, "0.0.0.0", () => {
    console.log(`BlockHost API running on port ${PORT}`);

    if (nodeManager.nodeAvailable) {
        console.log("Minecraft node configuration detected.");
    } else {
        console.log("No Minecraft nodes configured. Running in node-less mode.");
    }
});
