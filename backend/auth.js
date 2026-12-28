
const express = require("express");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const router = express.Router();
const db = new Database("blockhost.db");

db.pragma("journal_mode = WAL");

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
`);

const loginLimiter = require("express-rate-limit")({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many login attempts. Try again later." }
});

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString("hex");
}

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function createSession(userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

    db.prepare(`
        INSERT INTO sessions (token_hash, user_id, expires_at)
        VALUES (?, ?, ?)
    `).run(tokenHash, userId, expiresAt);

    return token;
}

// REGISTER
router.post("/register", loginLimiter, (req, res) => {
    try {
        const { username, password } = req.body;

        if (typeof username !== "string" ||
            !/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
            return res.status(400).json({
                error: "Username must be 3–20 characters."
            });
        }

        if (typeof password !== "string" ||
            password.length < 12 ||
            password.length > 128) {
            return res.status(400).json({
                error: "Password must be 12–128 characters."
            });
        }

        const existing = db.prepare(
            "SELECT id FROM users WHERE username = ?"
        ).get(username);

        if (existing) {
            return res.status(409).json({
                error: "Username already exists."
            });
        }

        const salt = crypto.randomBytes(16).toString("hex");
        const passwordHash = hashPassword(password, salt);

        const result = db.prepare(`
            INSERT INTO users (username, password_hash, password_salt)
            VALUES (?, ?, ?)
        `).run(username, passwordHash, salt);

        res.status(201).json({
            message: "Account created successfully.",
            user: {
                id: result.lastInsertRowid,
                username
            }
        });
    } catch (error) {
        console.error("Registration error:", error);
        res.status(500).json({ error: "Registration failed." });
    }
});

// LOGIN
router.post("/login", loginLimiter, (req, res) => {
    try {
        const { username, password } = req.body;

        if (typeof username !== "string" ||
            typeof password !== "string") {
            return res.status(400).json({
                error: "Username and password are required."
            });
        }

        const user = db.prepare(
            "SELECT * FROM users WHERE username = ?"
        ).get(username);

        if (!user) {
            return res.status(401).json({
                error: "Invalid username or password."
            });
        }

        const attemptedHash = Buffer.from(
            hashPassword(password, user.password_salt),
            "hex"
        );

        const storedHash = Buffer.from(user.password_hash, "hex");

        if (
            attemptedHash.length !== storedHash.length ||
            !crypto.timingSafeEqual(attemptedHash, storedHash)
        ) {
            return res.status(401).json({
                error: "Invalid username or password."
            });
        }

        const token = createSession(user.id);

        res.json({
            token,
            user: {
                id: user.id,
                username: user.username
            }
        });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({ error: "Login failed." });
    }
});

// AUTHENTICATION MIDDLEWARE
function authenticate(req, res, next) {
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

    const session = db.prepare(`
        SELECT sessions.user_id, sessions.expires_at, users.username
        FROM sessions
        JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ?
    `).get(hashToken(token));

    if (!session || session.expires_at < Date.now()) {
        if (session) {
            db.prepare(
                "DELETE FROM sessions WHERE token_hash = ?"
            ).run(hashToken(token));
        }

        return res.status(401).json({
            error: "Session expired. Please log in again."
        });
    }

    req.user = {
        id: session.user_id,
        username: session.username
    };

    next();
}

// CURRENT USER
router.get("/me", authenticate, (req, res) => {
    res.json({ user: req.user });
});

// LOGOUT
router.post("/logout", authenticate, (req, res) => {
    const token = req.headers.authorization.slice(7);

    db.prepare(
        "DELETE FROM sessions WHERE token_hash = ?"
    ).run(hashToken(token));

    res.json({ message: "Logged out successfully." });
});

module.exports = {
    router,
    authenticate
};
