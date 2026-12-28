
const Database = require("better-sqlite3");

const db = new Database("blockhost.db");

db.exec(`
    CREATE TABLE IF NOT EXISTS server_ownership (
        server_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
`);

function registerOwnership(serverId, userId) {
    db.prepare(`
        INSERT INTO server_ownership
        (server_id, user_id, created_at)
        VALUES (?, ?, ?)
    `).run(serverId, userId, new Date().toISOString());
}

function ownsServer(serverId, userId) {
    const result = db.prepare(`
        SELECT server_id
        FROM server_ownership
        WHERE server_id = ? AND user_id = ?
    `).get(serverId, userId);

    return Boolean(result);
}

function requireServerOwnership(req, res, next) {
    const { id } = req.params;

    if (!ownsServer(id, req.user.id)) {
        return res.status(404).json({
            error: "Server not found"
        });
    }

    next();
}

module.exports = {
    registerOwnership,
    ownsServer,
    requireServerOwnership
};
