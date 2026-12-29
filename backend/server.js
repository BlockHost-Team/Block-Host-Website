
"use strict";

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { createClient } = require("@libsql/client");

const auth = require("./auth");
const admin = require("./admin");
const nodeManager = require("./nodeManager");

const {
    registerOwnership,
    ownsServer
} = require("./serverAccess");

const app = express();

const PORT = Number(process.env.PORT) || 3000;

const plansDb = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN
});

// --------------------------------------------------
// SECURITY AND CONFIGURATION
// --------------------------------------------------

app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(helmet());

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);

app.use(cors({
    origin(origin, callback) {
        if (!origin) {
            return callback(null, true);
        }

        if (
            allowedOrigins.length === 0 ||
            allowedOrigins.includes(origin)
        ) {
            return callback(null, true);
        }

        return callback(new Error("Origin not allowed by CORS."));
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: false
}));

app.use(express.json({ limit: "20kb" }));

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: "Too many requests. Please try again later."
    }
});

app.use("/api", apiLimiter);

// --------------------------------------------------
// AUTHENTICATION ROUTES
// --------------------------------------------------

app.use("/api/auth", auth.router);

// --------------------------------------------------
// ADMIN ROUTES
// --------------------------------------------------

app.use("/api/admin", admin.router);

// --------------------------------------------------
// HEALTH CHECK
// --------------------------------------------------

app.get("/api/health", (req, res) => {
    res.json({
        status: "online",
        service: "BlockHost API",
        timestamp: new Date().toISOString()
    });
});

// --------------------------------------------------
// PUBLIC ACTIVE PLANS
// --------------------------------------------------

app.get("/api/plans", async (req, res) => {
    try {
        const game = req.query.game;

        if (!["minecraft", "rust"].includes(game)) {
            return res.status(400).json({
                error: "Game must be minecraft or rust."
            });
        }

        const result = await plansDb.execute({
            sql: `
                SELECT
                    id,
                    game,
                    name,
                    description,
                    price_cents,
                    memory_mb,
                    storage_gb
                FROM plans
                WHERE game = ? AND active = 1
                ORDER BY price_cents ASC, id ASC
            `,
            args: [game]
        });

        res.json({
            plans: result.rows
        });
    } catch (error) {
        console.error("Public plans error:", error);

        res.status(500).json({
            error: "Could not load plans."
        });
    }
});

// --------------------------------------------------
// AUTHENTICATION HELPER
// --------------------------------------------------

function requireAuth(req, res, next) {
    return auth.authenticate(req, res, next);
}

// --------------------------------------------------
// NODE HEALTH
// --------------------------------------------------

app.get("/api/node/health", requireAuth, async (req, res) => {
    try {
        const health = await nodeManager.getNodeHealth();

        res.json({
            available: true,
            node: health
        });
    } catch (error) {
        res.status(503).json({
            available: false,
            error: error.message || "Node unavailable."
        });
    }
});

// --------------------------------------------------
// NODE METRICS
// --------------------------------------------------

app.get("/api/node/metrics", requireAuth, async (req, res) => {
    try {
        const metrics = await nodeManager.getNodeMetrics();

        res.json({
            available: true,
            metrics
        });
    } catch (error) {
        res.status(503).json({
            available: false,
            error: error.message || "Node metrics unavailable."
        });
    }
});

// --------------------------------------------------
// USER DASHBOARD
// --------------------------------------------------

app.get("/api/dashboard", requireAuth, async (req, res) => {
    try {
        const result = await nodeManager.getServers();

        const allServers = Array.isArray(result)
            ? result
            : Array.isArray(result.servers)
                ? result.servers
                : [];

        const userServers = allServers.filter(server =>
            server &&
            server.id &&
            ownsServer(String(server.id), req.user.id)
        );

        res.json({
            user: req.user,
            servers: userServers,
            nodeAvailable: nodeManager.nodeAvailable
        });
    } catch (error) {
        console.error("Dashboard error:", error);

        res.status(503).json({
            error: "Could not load your servers.",
            servers: [],
            nodeAvailable: false
        });
    }
});

// --------------------------------------------------
// CREATE REAL SERVER
// --------------------------------------------------

app.post("/api/servers", requireAuth, async (req, res) => {
    try {
        const {
            name,
            memoryMb,
            eulaAccepted
        } = req.body;

        if (
            typeof name !== "string" ||
            !/^[a-zA-Z0-9_-]{3,24}$/.test(name)
        ) {
            return res.status(400).json({
                error: "Server name must be 3–24 characters and contain only letters, numbers, underscores or hyphens."
            });
        }

        if (
            !Number.isInteger(memoryMb) ||
            memoryMb < 1024 ||
            memoryMb > 4096
        ) {
            return res.status(400).json({
                error: "Memory must be between 1024 and 4096 MB."
            });
        }

        if (eulaAccepted !== true) {
            return res.status(400).json({
                error: "You must accept the Minecraft EULA."
            });
        }

        const server = await nodeManager.createServer(
            name,
            memoryMb,
            true
        );

        if (!server || !server.id) {
            throw new Error(
                "The node did not return a valid server ID."
            );
        }

        registerOwnership(String(server.id), req.user.id);

        res.status(201).json({
            message: "Server created successfully.",
            server
        });
    } catch (error) {
        console.error("Create server error:", error);

        res.status(500).json({
            error: error.message || "Could not create server."
        });
    }
});

// --------------------------------------------------
// SERVER OWNERSHIP CHECK
// --------------------------------------------------

function checkOwnership(req, res, next) {
    const serverId = req.params.id;

    if (
        typeof serverId !== "string" ||
        !serverId ||
        !ownsServer(serverId, req.user.id)
    ) {
        return res.status(404).json({
            error: "Server not found."
        });
    }

    next();
}

// --------------------------------------------------
// START SERVER
// --------------------------------------------------

app.post(
    "/api/servers/:id/start",
    requireAuth,
    checkOwnership,
    async (req, res) => {
        try {
            const server = await nodeManager.startServer(req.params.id);

            res.json({
                message: "Server start requested.",
                server
            });
        } catch (error) {
            console.error("Start server error:", error);

            res.status(500).json({
                error: error.message || "Could not start server."
            });
        }
    }
);

// --------------------------------------------------
// STOP SERVER
// --------------------------------------------------

app.post(
    "/api/servers/:id/stop",
    requireAuth,
    checkOwnership,
    async (req, res) => {
        try {
            const server = await nodeManager.stopServer(req.params.id);

            res.json({
                message: "Server stop requested.",
                server
            });
        } catch (error) {
            console.error("Stop server error:", error);

            res.status(500).json({
                error: error.message || "Could not stop server."
            });
        }
    }
);

// --------------------------------------------------
// SERVER LOGS
// --------------------------------------------------

app.get(
    "/api/servers/:id/logs",
    requireAuth,
    checkOwnership,
    async (req, res) => {
        try {
            const logs = await nodeManager.getServerLogs(req.params.id);

            res.json({ logs });
        } catch (error) {
            console.error("Server logs error:", error);

            res.status(500).json({
                error: error.message || "Could not retrieve server logs."
            });
        }
    }
);

// --------------------------------------------------
// 404 HANDLER
// --------------------------------------------------

app.use((req, res) => {
    res.status(404).json({
        error: "API endpoint not found."
    });
});

// --------------------------------------------------
// GLOBAL ERROR HANDLER
// --------------------------------------------------

app.use((error, req, res, next) => {
    console.error("Unhandled API error:", error);

    if (res.headersSent) {
        return next(error);
    }

    if (error.message === "Origin not allowed by CORS.") {
        return res.status(403).json({
            error: "This origin is not allowed."
        });
    }

    res.status(500).json({
        error: "Internal server error."
    });
});

// --------------------------------------------------
// START APPLICATION
// --------------------------------------------------

async function startServer() {
    try {
        console.log("Initializing BlockHost admin system...");

        await admin.initializeAdmin();

        app.listen(PORT, "0.0.0.0", () => {
            console.log("----------------------------------");
            console.log("       BLOCKHOST API ONLINE       ");
            console.log("----------------------------------");
            console.log(`Port: ${PORT}`);
            console.log(`Node available: ${nodeManager.nodeAvailable}`);
            console.log("Admin system: initialized");
            console.log("----------------------------------");
        });
    } catch (error) {
        console.error("BlockHost startup failed:", error);
        process.exit(1);
    }
}

startServer();

module.exports = app;
