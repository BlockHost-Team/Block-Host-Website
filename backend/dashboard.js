
const express = require("express");
const router = express.Router();

const { authenticate } = require("./auth");
const { ownsServer } = require("./serverAccess");
const nodeManager = require("./nodeManager");

router.use(authenticate);

// Dashboard overview
router.get("/", async (req, res) => {
    try {
        const result = await nodeManager.getServers();

        const servers = result.servers.filter(server =>
            ownsServer(server.id, req.user.id)
        );

        res.json({
            user: {
                id: req.user.id,
                username: req.user.username
            },
            serverCount: servers.length,
            servers
        });
    } catch (error) {
        res.status(503).json({
            error: "Dashboard temporarily unavailable"
        });
    }
});

// Individual server information
router.get("/servers/:id", async (req, res) => {
    try {
        if (!ownsServer(req.params.id, req.user.id)) {
            return res.status(404).json({
                error: "Server not found"
            });
        }

        const result = await nodeManager.getServers();

        const server = result.servers.find(
            item => item.id === req.params.id
        );

        if (!server) {
            return res.status(404).json({
                error: "Server not found"
            });
        }

        res.json({ server });
    } catch {
        res.status(503).json({
            error: "Unable to retrieve server"
        });
    }
});

// Server console logs
router.get("/servers/:id/logs", async (req, res) => {
    try {
        if (!ownsServer(req.params.id, req.user.id)) {
            return res.status(404).json({
                error: "Server not found"
            });
        }

        const result = await nodeManager.getServerLogs(
            req.params.id
        );

        res.json(result);
    } catch {
        res.status(503).json({
            error: "Unable to retrieve console logs"
        });
    }
});

module.exports = router;
