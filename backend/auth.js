
const crypto = require("crypto");
const express = require("express");
const Database = require("better-sqlite3");

const router = express.Router();
const db = new Database("blockhost.db");

const SESSION_SECRET = process.env.SESSION_SECRET;

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters");
}

db.pragma("journal_mode = WAL");

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
`);

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString("hex");
}

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

// Register
router.post("/register", (req, res) => {
    const { username, password } = req.body || {};

    if (
        typeof username !== "string" ||
        !/^[a-zA-Z0-9_]{3,20}$/.test(username) ||
        typeof password !== "string" ||
        password.length < 12 ||
        password.length > 128
    ) {
        return res.status(400).json({
            error: "Invalid username or password"
        });
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(password, salt);
    const id = crypto.randomUUID();

    try {
        db.prepare(`
            INSERT INTO users
            (id, username, password_hash, salt, created_at)
            VALUES (?, ?, ?, ?, ?)
        `).run(
            id,
            username,
            passwordHash,
            salt,
            new Date().toISOString()
        );

        res.status(201).json({
            message: "Account created"
        });
    } catch {
        res.status(409).json({
            error: "Username already exists"
        });
    }
});

// Login
router.post("/login", (req, res) => {
    const { username, password } = req.body || {};

    if (typeof username !== "string" ||
        typeof password !== "string") {
        return res.status(400).json({
            error: "Invalid login"
        });
    }

    const user = db.prepare(
        "SELECT * FROM users WHERE username = ?"
    ).get(username);

    if (!user) {
        return res.status(401).json({
            error: "Invalid username or password"
        });
    }

    const suppliedHash = Buffer.from(
        hashPassword(password, user.salt),
        "hex"
    );

    const storedHash = Buffer.from(user.password_hash, "hex");

    if (
        suppliedHash.length !== storedHash.length ||
        !crypto.timingSafeEqual(suppliedHash, storedHash)
    ) {
        return res.status(401).json({
            error: "Invalid username or password"
        });
    }

    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = Date.now() + (24 * 60 * 60 * 1000);

    db.prepare(`
        INSERT INTO sessions (token_hash, user_id, expires_at)
        VALUES (?, ?, ?)
    `).run(hashToken(token), user.id, expiresAt);

    res.json({
        token,
        expiresAt,
        user: {
            id: user.id,
            username: user.username,
            role: user.role
        }
    });
});

// Authentication middleware
function authenticate(req, res, next) {
    const authorization = req.headers.authorization || "";
    const token = authorization.startsWith("Bearer ")
        ? authorization.slice(7)
        : "";

    if (!/^[a-f0-9]{64}$/i.test(token)) {
        return res.status(401).json({
            error: "Authentication required"
        });
    }

    const session = db.prepare(`
        SELECT users.id, users.username, users.role
        FROM sessions
        JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ?
        AND sessions.expires_at > ?
    `).get(hashToken(token), Date.now());

    if (!session) {
        return res.status(401).json({
            error: "Session expired or invalid"
        });
    }

    req.user = session;
    next();
}

// Current account
router.get("/me", authenticate, (req, res) => {
    res.json({ user: req.user });
});

// Logout
router.post("/logout", authenticate, (req, res) => {
    const token = req.headers.authorization.slice(7);

    db.prepare(
        "DELETE FROM sessions WHERE token_hash = ?"
    ).run(hashToken(token));

    res.json({
        message: "Logged out"
    });
});

module.exports = {
    router,
    authenticate
};
