
"use strict";

const express = require("express");
const crypto = require("crypto");
const { createClient } = require("@libsql/client");
const { authenticate } = require("./auth");
const nodeManager = require("./nodeManager");

const router = express.Router();

if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) {
    throw new Error("Missing Turso database configuration.");
}

const db = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN
});

let databaseReady;

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString("hex");
}

function safeCompare(a, b) {
    if (typeof a !== "string" || typeof b !== "string") {
        return false;
    }

    const first = Buffer.from(a);
    const second = Buffer.from(b);

    return first.length === second.length &&
        crypto.timingSafeEqual(first, second);
}

async function ensureAdminDatabase() {
    if (!databaseReady) {
        databaseReady = (async () => {
            await db.execute("PRAGMA foreign_keys = ON");

            await db.execute(`
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    password_salt TEXT NOT NULL,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                )
            `);

            await db.execute(`
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    expires_at INTEGER NOT NULL,
                    FOREIGN KEY(user_id) REFERENCES users(id)
                )
            `);

            await db.execute(`
                CREATE TABLE IF NOT EXISTS admin_users (
                    user_id INTEGER PRIMARY KEY,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(user_id) REFERENCES users(id)
                )
            `);

            await db.execute(`
                CREATE TABLE IF NOT EXISTS plans (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game TEXT NOT NULL,
                    name TEXT NOT NULL,
                    description TEXT DEFAULT '',
                    price_cents INTEGER NOT NULL,
                    memory_mb INTEGER NOT NULL,
                    storage_gb INTEGER NOT NULL,
                    active INTEGER DEFAULT 1,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                )
            `);

            await db.execute(`
                CREATE TABLE IF NOT EXISTS promo_codes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT NOT NULL UNIQUE,
                    discount_percent INTEGER NOT NULL,
                    max_uses INTEGER,
                    uses INTEGER DEFAULT 0,
                    expires_at TEXT,
                    active INTEGER DEFAULT 1,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                )
            `);

            await db.execute(`
                CREATE TABLE IF NOT EXISTS site_settings (
                    setting_key TEXT PRIMARY KEY,
                    setting_value TEXT NOT NULL
                )
            `);
        })();
    }

    return databaseReady;
}

async function initializeAdmin() {
    await ensureAdminDatabase();

    const username = process.env.BLOCKHOST_ADMIN_USERNAME;
    const password = process.env.BLOCKHOST_ADMIN_PASSWORD;

    if (!username || !password) {
        throw new Error(
            "Set BLOCKHOST_ADMIN_USERNAME and BLOCKHOST_ADMIN_PASSWORD."
        );
    }

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
        throw new Error("Invalid BLOCKHOST_ADMIN_USERNAME.");
    }

    if (password.length < 16 || password.length > 128) {
        throw new Error("Admin password must be 16–128 characters.");
    }

    const existing = await db.execute({
        sql: "SELECT id FROM users WHERE username = ?",
        args: [username]
    });

    let userId;

    if (existing.rows.length > 0) {
        userId = Number(existing.rows[0].id);

        const adminCheck = await db.execute({
            sql: "SELECT user_id FROM admin_users WHERE user_id = ?",
            args: [userId]
        });

        if (adminCheck.rows.length === 0) {
            throw new Error(
                "Configured admin username already belongs to a non-admin account."
            );
        }
    } else {
        const salt = crypto.randomBytes(16).toString("hex");

        const result = await db.execute({
            sql: `
                INSERT INTO users (username, password_hash, password_salt)
                VALUES (?, ?, ?)
                RETURNING id
            `,
            args: [username, hashPassword(password, salt), salt]
        });

        userId = Number(result.rows[0].id);
    }

    await db.execute({
        sql: `
            INSERT OR IGNORE INTO admin_users (user_id)
            VALUES (?)
        `,
        args: [userId]
    });

    console.log("BlockHost admin initialized.");
}

// Authentication and admin authorization
router.use(async (req, res, next) => {
    try {
        await ensureAdminDatabase();
        authenticate(req, res, next);
    } catch (error) {
        console.error("Admin authentication error:", error);
        res.status(500).json({
            error: "Authentication failed."
        });
    }
});

async function requireAdmin(req, res, next) {
    try {
        const result = await db.execute({
            sql: "SELECT user_id FROM admin_users WHERE user_id = ?",
            args: [req.user.id]
        });

        if (result.rows.length === 0) {
            return res.status(403).json({
                error: "Administrator access required."
            });
        }

        next();
    } catch (error) {
        console.error("Admin authorization error:", error);

        res.status(500).json({
            error: "Authorization failed."
        });
    }
}

router.use(requireAdmin);

// ADMIN STATUS
router.get("/me", (req, res) => {
    res.json({
        admin: true,
        username: req.user.username
    });
});

// STATISTICS
router.get("/stats", async (req, res) => {
    try {
        const [users, plans, promos] = await Promise.all([
            db.execute("SELECT COUNT(*) AS total FROM users"),
            db.execute("SELECT COUNT(*) AS total FROM plans"),
            db.execute("SELECT COUNT(*) AS total FROM promo_codes")
        ]);

        let servers = 0;
        let nodeAvailable = false;

        try {
            const result = await nodeManager.getServers();

            servers = Array.isArray(result)
                ? result.length
                : Array.isArray(result.servers)
                    ? result.servers.length
                    : 0;

            nodeAvailable = true;
        } catch {
            nodeAvailable = false;
        }

        res.json({
            users: Number(users.rows[0].total),
            servers,
            plans: Number(plans.rows[0].total),
            promoCodes: Number(promos.rows[0].total),
            nodeAvailable
        });
    } catch (error) {
        console.error("Statistics error:", error);

        res.status(500).json({
            error: "Could not load statistics."
        });
    }
});

// GET PLANS
router.get("/plans", async (req, res) => {
    try {
        const result = await db.execute(
            "SELECT * FROM plans ORDER BY id DESC"
        );

        res.json({ plans: result.rows });
    } catch (error) {
        res.status(500).json({
            error: "Could not load plans."
        });
    }
});

// CREATE PLAN
router.post("/plans", async (req, res) => {
    try {
        const {
            game,
            name,
            description,
            priceCents,
            memoryMb,
            storageGb
        } = req.body;

        if (
            !["minecraft", "rust"].includes(game) ||
            typeof name !== "string" ||
            name.trim().length < 2 ||
            name.trim().length > 50 ||
            typeof description !== "string" ||
            description.length > 500 ||
            !Number.isSafeInteger(priceCents) ||
            priceCents < 0 ||
            priceCents > 100000000 ||
            !Number.isInteger(memoryMb) ||
            memoryMb < 512 ||
            memoryMb > 1048576 ||
            !Number.isInteger(storageGb) ||
            storageGb < 1 ||
            storageGb > 10000
        ) {
            return res.status(400).json({
                error: "Invalid plan data."
            });
        }

        const result = await db.execute({
            sql: `
                INSERT INTO plans
                (game, name, description, price_cents, memory_mb, storage_gb)
                VALUES (?, ?, ?, ?, ?, ?)
                RETURNING *
            `,
            args: [
                game,
                name.trim(),
                description,
                priceCents,
                memoryMb,
                storageGb
            ]
        });

        res.status(201).json({
            plan: result.rows[0]
        });
    } catch (error) {
        console.error("Create plan error:", error);

        res.status(500).json({
            error: "Could not create plan."
        });
    }
});

// UPDATE PLAN
router.put("/plans/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);

        const {
            game,
            name,
            description,
            priceCents,
            memoryMb,
            storageGb,
            active
        } = req.body;

        if (
            !Number.isSafeInteger(id) ||
            id < 1 ||
            !["minecraft", "rust"].includes(game) ||
            typeof name !== "string" ||
            name.trim().length < 2 ||
            name.trim().length > 50 ||
            typeof description !== "string" ||
            description.length > 500 ||
            !Number.isSafeInteger(priceCents) ||
            priceCents < 0 ||
            priceCents > 100000000 ||
            !Number.isInteger(memoryMb) ||
            memoryMb < 512 ||
            memoryMb > 1048576 ||
            !Number.isInteger(storageGb) ||
            storageGb < 1 ||
            storageGb > 10000 ||
            typeof active !== "boolean"
        ) {
            return res.status(400).json({
                error: "Invalid plan data."
            });
        }

        const result = await db.execute({
            sql: `
                UPDATE plans SET
                    game = ?,
                    name = ?,
                    description = ?,
                    price_cents = ?,
                    memory_mb = ?,
                    storage_gb = ?,
                    active = ?
                WHERE id = ?
            `,
            args: [
                game,
                name.trim(),
                description,
                priceCents,
                memoryMb,
                storageGb,
                active ? 1 : 0,
                id
            ]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({
                error: "Plan not found."
            });
        }

        res.json({
            message: "Plan updated."
        });
    } catch (error) {
        console.error("Update plan error:", error);

        res.status(500).json({
            error: "Could not update plan."
        });
    }
});

// DELETE PLAN
router.delete("/plans/:id", async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({
            error: "Invalid plan ID."
        });
    }

    try {
        const result = await db.execute({
            sql: "DELETE FROM plans WHERE id = ?",
            args: [id]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({
                error: "Plan not found."
            });
        }

        res.json({
            message: "Plan deleted."
        });
    } catch (error) {
        res.status(500).json({
            error: "Could not delete plan."
        });
    }
});

// GET PROMO CODES
router.get("/promos", async (req, res) => {
    try {
        const result = await db.execute(
            "SELECT * FROM promo_codes ORDER BY id DESC"
        );

        res.json({
            promos: result.rows
        });
    } catch (error) {
        res.status(500).json({
            error: "Could not load promo codes."
        });
    }
});

// CREATE PROMO CODE
router.post("/promos", async (req, res) => {
    try {
        const {
            code,
            discountPercent,
            maxUses,
            expiresAt
        } = req.body;

        const validMaxUses =
            maxUses === null ||
            (Number.isInteger(maxUses) && maxUses >= 1);

        const validExpiry =
            expiresAt === null ||
            (
                typeof expiresAt === "string" &&
                Number.isFinite(Date.parse(expiresAt))
            );

        if (
            typeof code !== "string" ||
            !/^[A-Z0-9_-]{3,30}$/.test(code) ||
            !Number.isInteger(discountPercent) ||
            discountPercent < 1 ||
            discountPercent > 100 ||
            !validMaxUses ||
            !validExpiry
        ) {
            return res.status(400).json({
                error: "Invalid promo code data."
            });
        }

        const result = await db.execute({
            sql: `
                INSERT INTO promo_codes
                (code, discount_percent, max_uses, expires_at)
                VALUES (?, ?, ?, ?)
                RETURNING *
            `,
            args: [
                code,
                discountPercent,
                maxUses,
                expiresAt
            ]
        });

        res.status(201).json({
            promo: result.rows[0]
        });
    } catch (error) {
        if (String(error.message).includes("UNIQUE constraint")) {
            return res.status(409).json({
                error: "Promo code already exists."
            });
        }

        console.error("Create promo error:", error);

        res.status(500).json({
            error: "Could not create promo code."
        });
    }
});

// UPDATE PROMO CODE
router.put("/promos/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);

        const {
            discountPercent,
            maxUses,
            expiresAt,
            active
        } = req.body;

        const validMaxUses =
            maxUses === null ||
            (Number.isInteger(maxUses) && maxUses >= 1);

        const validExpiry =
            expiresAt === null ||
            (
                typeof expiresAt === "string" &&
                Number.isFinite(Date.parse(expiresAt))
            );

        if (
            !Number.isSafeInteger(id) ||
            id < 1 ||
            !Number.isInteger(discountPercent) ||
            discountPercent < 1 ||
            discountPercent > 100 ||
            !validMaxUses ||
            !validExpiry ||
            typeof active !== "boolean"
        ) {
            return res.status(400).json({
                error: "Invalid promo data."
            });
        }

        const result = await db.execute({
            sql: `
                UPDATE promo_codes SET
                    discount_percent = ?,
                    max_uses = ?,
                    expires_at = ?,
                    active = ?
                WHERE id = ?
            `,
            args: [
                discountPercent,
                maxUses,
                expiresAt,
                active ? 1 : 0,
                id
            ]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({
                error: "Promo code not found."
            });
        }

        res.json({
            message: "Promo code updated."
        });
    } catch (error) {
        console.error("Update promo error:", error);

        res.status(500).json({
            error: "Could not update promo code."
        });
    }
});

// DELETE PROMO CODE
router.delete("/promos/:id", async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({
            error: "Invalid promo ID."
        });
    }

    try {
        const result = await db.execute({
            sql: "DELETE FROM promo_codes WHERE id = ?",
            args: [id]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({
                error: "Promo code not found."
            });
        }

        res.json({
            message: "Promo code deleted."
        });
    } catch (error) {
        res.status(500).json({
            error: "Could not delete promo code."
        });
    }
});

// GET WEBSITE SETTINGS
router.get("/settings", async (req, res) => {
    try {
        const result = await db.execute(
            "SELECT setting_key, setting_value FROM site_settings"
        );

        const settings = {};

        for (const row of result.rows) {
            settings[row.setting_key] = row.setting_value;
        }

        res.json({ settings });
    } catch (error) {
        res.status(500).json({
            error: "Could not load settings."
        });
    }
});

// UPDATE WEBSITE SETTINGS
router.put("/settings", async (req, res) => {
    const allowed = [
        "siteName",
        "description",
        "announcement"
    ];

    try {
        for (const key of allowed) {
            if (req.body[key] === undefined) {
                continue;
            }

            if (
                typeof req.body[key] !== "string" ||
                req.body[key].length > 500
            ) {
                return res.status(400).json({
                    error: `Invalid setting: ${key}`
                });
            }

            await db.execute({
                sql: `
                    INSERT INTO site_settings (setting_key, setting_value)
                    VALUES (?, ?)
                    ON CONFLICT(setting_key)
                    DO UPDATE SET setting_value = excluded.setting_value
                `,
                args: [key, req.body[key]]
            });
        }

        res.json({
            message: "Settings saved."
        });
    } catch (error) {
        console.error("Settings error:", error);

        res.status(500).json({
            error: "Could not save settings."
        });
    }
});

// FOUNDER-ONLY ADMIN PASSWORD CHANGE
router.post("/change-admin-password", async (req, res) => {
    try {
        const founderSecret = process.env.BLOCKHOST_FOUNDER_SECRET;

        const {
            currentPassword,
            newPassword,
            founderKey
        } = req.body;

        if (
            !founderSecret ||
            !safeCompare(founderKey, founderSecret)
        ) {
            return res.status(403).json({
                error: "Founder authorization failed."
            });
        }

        if (
            typeof currentPassword !== "string" ||
            typeof newPassword !== "string" ||
            newPassword.length < 16 ||
            newPassword.length > 128
        ) {
            return res.status(400).json({
                error: "New password must be 16–128 characters."
            });
        }

        const result = await db.execute({
            sql: `
                SELECT password_hash, password_salt
                FROM users
                WHERE id = ?
            `,
            args: [req.user.id]
        });

        const user = result.rows[0];

        if (
            !user ||
            !safeCompare(
                hashPassword(currentPassword, user.password_salt),
                user.password_hash
            )
        ) {
            return res.status(401).json({
                error: "Current password is incorrect."
            });
        }

        const salt = crypto.randomBytes(16).toString("hex");

        await db.execute({
            sql: `
                UPDATE users
                SET password_hash = ?, password_salt = ?
                WHERE id = ?
            `,
            args: [
                hashPassword(newPassword, salt),
                salt,
                req.user.id
            ]
        });

        res.json({
            message: "Admin password changed successfully."
        });
    } catch (error) {
        console.error("Password change error:", error);

        res.status(500).json({
            error: "Could not change password."
        });
    }
});

module.exports = {
    router,
    initializeAdmin
};
