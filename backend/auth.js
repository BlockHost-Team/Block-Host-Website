
const express = require("express");
const crypto = require("crypto");
const { createClient } = require("@libsql/client");
const rateLimit = require("express-rate-limit");

const router = express.Router();

// TURSO DATABASE CONNECTION
if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) {
    throw new Error("Missing Turso database configuration.");
}

const db = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN
});

// DATABASE INITIALIZATION
let dbReady;

function ensureDatabase() {
    if (!dbReady) {
        dbReady = (async () => {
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
        })();
    }

    return dbReady;
}

// LOGIN RATE LIMITER
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: "Too many login attempts. Try again later."
    }
});

// PASSWORD HASHING
function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString("hex");
}

// TOKEN HASHING
function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

// CREATE SESSION
async function createSession(userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

    await db.execute({
        sql: `
            INSERT INTO sessions (token_hash, user_id, expires_at)
            VALUES (?, ?, ?)
        `,
        args: [tokenHash, userId, expiresAt]
    });

    return token;
}

// REGISTER
router.post("/register", loginLimiter, async (req, res) => {
    try {
        await ensureDatabase();

        const { username, password } = req.body;

        if (
            typeof username !== "string" ||
            !/^[a-zA-Z0-9_]{3,20}$/.test(username)
        ) {
            return res.status(400).json({
                error: "Username must be 3–20 characters."
            });
        }

        if (
            typeof password !== "string" ||
            password.length < 12 ||
            password.length > 128
        ) {
            return res.status(400).json({
                error: "Password must be 12–128 characters."
            });
        }

        const existing = await db.execute({
            sql: "SELECT id FROM users WHERE username = ?",
            args: [username]
        });

        if (existing.rows.length > 0) {
            return res.status(409).json({
                error: "Username already exists."
            });
        }

        const salt = crypto.randomBytes(16).toString("hex");
        const passwordHash = hashPassword(password, salt);

        const result = await db.execute({
            sql: `
                INSERT INTO users (username, password_hash, password_salt)
                VALUES (?, ?, ?)
                RETURNING id
            `,
            args: [username, passwordHash, salt]
        });

        res.status(201).json({
            message: "Account created successfully.",
            user: {
                id: Number(result.rows[0].id),
                username
            }
        });

    } catch (error) {
        if (
            error.message &&
            error.message.includes("UNIQUE constraint failed")
        ) {
            return res.status(409).json({
                error: "Username already exists."
            });
        }

        console.error("Registration error:", error);

        res.status(500).json({
            error: "Registration failed."
        });
    }
});

// LOGIN
router.post("/login", loginLimiter, async (req, res) => {
    try {
        await ensureDatabase();

        const { username, password } = req.body;

        if (
            typeof username !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                error: "Username and password are required."
            });
        }

        const result = await db.execute({
            sql: "SELECT * FROM users WHERE username = ?",
            args: [username]
        });

        const user = result.rows[0];

        if (!user) {
            return res.status(401).json({
                error: "Invalid username or password."
            });
        }

        const attemptedHash = Buffer.from(
            hashPassword(password, user.password_salt),
            "hex"
        );

        const storedHash = Buffer.from(
            user.password_hash,
            "hex"
        );

        if (
            attemptedHash.length !== storedHash.length ||
            !crypto.timingSafeEqual(attemptedHash, storedHash)
        ) {
            return res.status(401).json({
                error: "Invalid username or password."
            });
        }

        const token = await createSession(user.id);

        res.json({
            token,
            user: {
                id: Number(user.id),
                username: user.username
            }
        });

    } catch (error) {
        console.error("Login error:", error);

        res.status(500).json({
            error: "Login failed."
        });
    }
});

// AUTHENTICATION MIDDLEWARE
async function authenticate(req, res, next) {
    try {
        await ensureDatabase();

        const authorization = req.headers.authorization || "";

        if (!authorization.startsWith("Bearer ")) {
            return res.status(401).json({
                error: "Authentication required."
            });
        }

        const token = authorization.slice(7);

        if (!/^[a-f0-9]{64}$/i.test(token)) {
            return res.status(401).json({
                error: "Invalid session."
            });
        }

        const tokenHash = hashToken(token);

        const result = await db.execute({
            sql: `
                SELECT
                    sessions.user_id,
                    sessions.expires_at,
                    users.username
                FROM sessions
                JOIN users ON users.id = sessions.user_id
                WHERE sessions.token_hash = ?
            `,
            args: [tokenHash]
        });

        const session = result.rows[0];

        if (!session || Number(session.expires_at) < Date.now()) {
            if (session) {
                await db.execute({
                    sql: "DELETE FROM sessions WHERE token_hash = ?",
                    args: [tokenHash]
                });
            }

            return res.status(401).json({
                error: "Session expired. Please log in again."
            });
        }

        req.user = {
            id: Number(session.user_id),
            username: session.username
        };

        next();

    } catch (error) {
        console.error("Authentication error:", error);

        res.status(500).json({
            error: "Authentication failed."
        });
    }
}

// CURRENT USER
router.get("/me", authenticate, (req, res) => {
    res.json({
        user: req.user
    });
});

// LOGOUT
router.post("/logout", authenticate, async (req, res) => {
    try {
        const token = req.headers.authorization.slice(7);

        await db.execute({
            sql: "DELETE FROM sessions WHERE token_hash = ?",
            args: [hashToken(token)]
        });

        res.json({
            message: "Logged out successfully."
        });

    } catch (error) {
        console.error("Logout error:", error);

        res.status(500).json({
            error: "Logout failed."
        });
    }
});

module.exports = {
    router,
    authenticate
};
