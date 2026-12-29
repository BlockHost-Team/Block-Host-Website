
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

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString("hex");
}

function safeCompare(a, b) {
    if (typeof a !== "string" || typeof b !== "string") return false;

    const first = Buffer.from(a);
    const second = Buffer.from(b);

    return first.length === second.length &&
        crypto.timingSafeEqual(first, second);
}

async function initializeAdmin() {
    await db.execute(`
        CREATE TABLE IF NOT EXISTS admin_users (
            user_id INTEGER PRIMARY KEY,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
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

    // Bootstrap the administrator from environment variables.
    const username = process.env.BLOCKHOST_ADMIN_USERNAME;
    const password = process.env.BLOCKHOST_ADMIN_PASSWORD;

    if (!username || !password) {
        throw new Error("Set BLOCKHOST_ADMIN_USERNAME and BLOCKHOST_ADMIN_PASSWORD.");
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

    if (existing.rows.length) {
        userId = Number(existing.rows[0].id);

        const adminCheck = await db.execute({
            sql: "SELECT user_id FROM admin_users WHERE user_id = ?",
            args: [userId]
        });

        if (!adminCheck.rows.length) {
            throw new Error(
                "The configured admin username already belongs to a non-admin account."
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

// Authentication and admin authorization.
router.use(authenticate);

async function requireAdmin(req, res, next) {
    try {
        const result = await db.execute({
            sql: "SELECT user_id FROM admin_users WHERE user_id = ?",
            args: [req.user.id]
        });

        if (!result.rows.length) {
            return res.status(403).json({
                error: "Administrator access required."
            });
        }

        next();
    } catch (error) {
        console.error("Admin authorization error:", error);
        res.status(500).json({ error: "Authorization failed." });
    }
}

router.use(requireAdmin);

router.get("/me", (req, res) => {
    res.json({
        admin: true,
        username: req.user.username
    });
});

// DASHBOARD STATISTICS
router.get("/stats", async (req, res) => {
    try {
        const users = await db.execute(
            "SELECT COUNT(*) AS total FROM users"
        );

        const plans = await db.execute(
            "SELECT COUNT(*) AS total FROM plans"
        );

        const promos = await db.execute(
            "SELECT COUNT(*) AS total FROM promo_codes"
        );

        let servers = 0;
        let nodeAvailable = false;

        try {
            const result = await nodeManager.getServers();
            servers = Array.isArray(result) ?
                result.length :
                Array.isArray(result.servers) ?
                    result.servers.length : 0;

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
        console.error("Admin statistics error:", error);
        res.status(500).json({ error: "Could not load statistics." });
    }
});

// PLANS
router.get("/plans", async (req, res) => {
    try {
        const result = await db.execute(
            "SELECT * FROM plans ORDER BY id DESC"
        );

        res.json({ plans: result.rows });
    } catch (error) {
        res.status(500).json({ error: "Could not load plans." });
    }
});

router.post("/plans", async (req, res) => {
    try {
        const {
            game, name, description,
            priceCents, memoryMb, storageGb
        } = req.body;

        if (!["minecraft", "rust"].includes(game)) {
            return res.status(400).json({ error: "Invalid game." });
        }

        if (typeof name !== "string" || name.trim().length < 2 ||
            name.trim().length > 50) {
            return res.status(400).json({ error: "Invalid plan name." });
        }

        if (typeof description !== "string" || description.length > 500) {
            return res.status(400).json({ error: "Invalid description." });
        }

        if (!Number.isSafeInteger(priceCents) || priceCents < 0 ||
            priceCents > 100000000) {
            return res.status(400).json({ error: "Invalid price." });
        }

        if (!Number.isInteger(memoryMb) || memoryMb < 512 ||
            memoryMb > 1048576) {
            return res.status(400).json({ error: "Invalid memory." });
        }

        if (!Number.isInteger(storageGb) || storageGb < 1 ||
            storageGb > 10000) {
            return res.status(400).json({ error: "Invalid storage." });
        }

        const result = await db.execute({
            sql: `
                INSERT INTO plans
                (game, name, description, price_cents, memory_mb, storage_gb)
                VALUES (?, ?, ?, ?, ?, ?)
                RETURNING *
            `,
            args: [
                game, name.trim(), description,
                priceCents, memoryMb, storageGb
            ]
        });

        res.status(201).json({ plan: result.rows[0] });
    } catch (error) {
        console.error("Create plan error:", error);
        res.status(500).json({ error: "Could not create plan." });
    }
});

router.put("/plans/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);
        const {
            game, name, description,
            priceCents, memoryMb, storageGb, active
        } = req.body;

        if (!Number.isSafeInteger(id) || id < 1 ||
            !["minecraft", "rust"].includes(game) ||
            typeof name !== "string" || name.trim().length < 2 ||
            name.trim().length > 50 ||
            typeof description !== "string" || description.length > 500 ||
            !Number.isSafeInteger(priceCents) || priceCents < 0 ||
            !Number.isInteger(memoryMb) || memoryMb < 512 ||
            !Number.isInteger(storageGb) || storageGb < 1 ||
            typeof active !== "boolean") {
            return res.status(400).json({ error: "Invalid plan data." });
        }

        const result = await db.execute({
            sql: `
                UPDATE plans SET
                    game = ?, name = ?, description = ?,
                    price_cents = ?, memory_mb = ?,
                    storage_gb = ?, active = ?
                WHERE id = ?
            `,
            args: [
                game, name.trim(), description,
                priceCents, memoryMb, storageGb,
                active ? 1 : 0, id
            ]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({ error: "Plan not found." });
        }

        res.json({ message: "Plan updated." });
    } catch (error) {
        res.status(500).json({ error: "Could not update plan." });
    }
});

router.delete("/plans/:id", async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ error: "Invalid plan ID." });
    }

    try {
        const result = await db.execute({
            sql: "DELETE FROM plans WHERE id = ?",
            args: [id]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({ error: "Plan not found." });
        }

        res.json({ message: "Plan deleted." });
    } catch {
        res.status(500).json({ error: "Could not delete plan." });
    }
});

// PROMO CODES
router.get("/promos", async (req, res) => {
    try {
        const result = await db.execute(
            "SELECT * FROM promo_codes ORDER BY id DESC"
        );

        res.json({ promos: result.rows });
    } catch {
        res.status(500).json({ error: "Could not load promo codes." });
    }
});

router.post("/promos", async (req, res) => {
    try {
        const {
            code, discountPercent, maxUses, expiresAt
        } = req.body;

        if (typeof code !== "string" ||
            !/^[A-Z0-9_-]{3,30}$/.test(code) ||
            !Number.isInteger(discountPercent) ||
            discountPercent < 1 || discountPercent > 100 ||
            (maxUses !== null &&
                (!Number.isInteger(maxUses) || maxUses < 1)) ||
            (expiresAt !== null &&
                (typeof expiresAt !== "string" ||
                 !Number.isFinite(Date.parse(expiresAt)))) {
            return res.status(400).json({ error: "Invalid promo code data." });
        }

        const result = await db.execute({
            sql: `
                INSERT INTO promo_codes
                (code, discount_percent, max_uses, expires_at)
                VALUES (?, ?, ?, ?)
                RETURNING *
            `,
            args: [code, discountPercent, maxUses, expiresAt]
        });

        res.status(201).json({ promo: result.rows[0] });
    } catch (error) {
        if (String(error.message).includes("UNIQUE constraint")) {
            return res.status(409).json({ error: "Promo code already exists." });
        }

        res.status(500).json({ error: "Could not create promo code." });
    }
});

router.put("/promos/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);
        const { discountPercent, maxUses, expiresAt, active } = req.body;

        if (!Number.isSafeInteger(id) || id < 1 ||
            !Number.isInteger(discountPercent) ||
            discountPercent < 1 || discountPercent > 100 ||
            (maxUses !== null &&
                (!Number.isInteger(maxUses) || maxUses < 1)) ||
            (expiresAt !== null &&
                (typeof expiresAt !== "string" ||
                 !Number.isFinite(Date.parse(expiresAt)))) ||
            typeof active !== "boolean") {
            return res.status(400).json({ error: "Invalid promo data." });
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
                discountPercent, maxUses,
                expiresAt, active ? 1 : 0, id
            ]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({ error: "Promo code not found." });
        }

        res.json({ message: "Promo code updated." });
    } catch {
        res.status(500).json({ error: "Could not update promo code." });
    }
});

router.delete("/promos/:id", async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ error: "Invalid promo ID." });
    }

    try {
        const result = await db.execute({
            sql: "DELETE FROM promo_codes WHERE id = ?",
            args: [id]
        });

        if (!result.rowsAffected) {
            return res.status(404).json({ error: "Promo code not found." });
        }

        res.json({ message: "Promo code deleted." });
    } catch {
        res.status(500).json({ error: "Could not delete promo code." });
    }
});

// WEBSITE SETTINGS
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
    } catch {
        res.status(500).json({ error: "Could not load settings." });
    }
});

router.put("/settings", async (req, res) => {
    const allowed = ["siteName", "description", "announcement"];

    try {
        for (const key of allowed) {
            if (req.body[key] !== undefined) {
                if (typeof req.body[key] !== "string" ||
                    req.body[key].length > 500) {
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
        }

        res.json({ message: "Settings saved." });
    } catch {
        res.status(500).json({ error: "Could not save settings." });
    }
});

// FOUNDER-ONLY ADMIN PASSWORD CHANGE
router.post("/change-admin-password", async (req, res) => {
    try {
        const founderSecret = process.env.BLOCKHOST_FOUNDER_SECRET;
        const { currentPassword, newPassword, founderKey } = req.body;

        if (!founderSecret || !safeCompare(founderKey, founderSecret)) {
            return res.status(403).json({
                error: "Founder authorization failed."
            });
        }

        if (typeof currentPassword !== "string" ||
            typeof newPassword !== "string" ||
            newPassword.length < 16 || newPassword.length > 128) {
            return res.status(400).json({
                error: "Invalid password. Use 16–128 characters."
            });
        }

        const result = await db.execute({
            sql: "SELECT password_hash, password_salt FROM users WHERE id = ?",
            args: [req.user.id]
        });

        const user = result.rows[0];

        if (!user || !safeCompare(
            hashPassword(currentPassword, user.password_salt),
            user.password_hash
        )) {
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
            args: [hashPassword(newPassword, salt), salt, req.user.id]
        });

        res.json({ message: "Admin password changed successfully." });
    } catch (error) {
        console.error("Password change error:", error);
        res.status(500).json({ error: "Could not change password." });
    }
});

module.exports = {
    router,
    initializeAdmin
};
