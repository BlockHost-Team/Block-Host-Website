
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const nodeManager = require("./nodeManager");

const app = express();
const PORT = process.env.PORT || 3000;

const allowedOrigins = (
    process.env.ALLOWED_ORIGINS || ""
).split(",").map(origin => origin.trim()).filter(Boolean);

app.disable("x-powered-by");
app.use(helmet());

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        callback(new Error("Origin not allowed"));
    }
}));

app.use(express.json({ limit: "10kb" }));

app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100
}));

// API health
app.get("/api/health", (req, res) => {
    res.json({
        status: "online",
        service: "BlockHost API"
    });
});

// Node health
app.get("/api/node/health", async (req, res) => {
    try {
        res.json(await nodeManager.getNodeHealth());
    } catch (error) {
        res.status(503).json({
            error: "Node unavailable"
        });
    }
});

// Node hardware metrics
app.get("/api/node/metrics", async (req, res) => {
    try {
        res.json(await nodeManager.getNodeMetrics());
    } catch (error) {
        res.status(503).json({
            error: "Unable to retrieve node metrics"
        });
    }
});

// List servers
app.get("/api/servers", async (req, res) => {
    try {
        res.json(await nodeManager.getServers());
    } catch (error) {
        res.status(503).json({
            error: "Unable to retrieve servers"
        });
    }
});

// Create server
app.post("/api/servers", async (req, res) => {
    try {
        const { name, memoryMb, eulaAccepted } = req.body;

        if (typeof name !== "string" ||
            !Number.isInteger(memoryMb) ||
            eulaAccepted !== true) {
            return res.status(400).json({
                error: "Invalid server configuration"
            });
        }

        const result = await nodeManager.createServer(
            name,
            memoryMb,
            eulaAccepted
        );

        res.status(201).json(result);

    } catch (error) {
        res.status(400).json({
            error: error.message
        });
    }
});

// Start server
app.post("/api/servers/:id/start", async (req, res) => {
    try {
        res.json(await nodeManager.startServer(req.params.id));
    } catch (error) {
        res.status(400).json({
            error: error.message
        });
    }
});

// Stop server
app.post("/api/servers/:id/stop", async (req, res) => {
    try {
        res.json(await nodeManager.stopServer(req.params.id));
    } catch (error) {
        res.status(400).json({
            error: error.message
        });
    }
});

// Server logs
app.get("/api/servers/:id/logs", async (req, res) => {
    try {
        res.json(await nodeManager.getServerLogs(req.params.id));
    } catch (error) {
        res.status(400).json({
            error: error.message
        });
    }
});

// Error handling
app.use((err, req, res, next) => {
    if (err.message === "Origin not allowed") {
        return res.status(403).json({
            error: "Origin not allowed"
        });
    }

    console.error(err);

    res.status(500).json({
        error: "Internal server error"
    });
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`BlockHost API running on port ${PORT}`);
});
