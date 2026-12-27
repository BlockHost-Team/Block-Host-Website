const express = require("express");
const helmet = require("helmet");
const si = require("systeminformation");
const os = require("os");

const app = express();

const PORT = Number(process.env.PORT || 3100);
const HOST = "127.0.0.1";
const NODE_TOKEN = process.env.NODE_AGENT_TOKEN;

if (!NODE_TOKEN || NODE_TOKEN.length < 32) {
    console.error("ERROR: Set NODE_AGENT_TOKEN to a secret of at least 32 characters.");
    process.exit(1);
}

app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "5kb" }));

// Authenticate every API request.
app.use("/api", (req, res, next) => {
    const token = req.headers.authorization;

    if (token !== `Bearer ${NODE_TOKEN}`) {
        return res.status(401).json({ error: "Unauthorized" });
    }

    next();
});

// Agent health
app.get("/api/health", (req, res) => {
    res.json({
        status: "online",
        agent: "BlockHost Node Agent",
        version: "1.0.0",
        uptime: Math.floor(process.uptime())
    });
});

// Hardware information
app.get("/api/metrics", async (req, res) => {
    try {
        const [cpu, memory, load, disks] = await Promise.all([
            si.cpu(),
            si.mem(),
            si.currentLoad(),
            si.fsSize()
        ]);

        res.json({
            node: os.hostname(),
            operatingSystem: {
                platform: os.platform(),
                release: os.release(),
                architecture: os.arch()
            },
            cpu: {
                manufacturer: cpu.manufacturer,
                brand: cpu.brand,
                cores: cpu.cores,
                usagePercent: Number(load.currentLoad.toFixed(2))
            },
            memory: {
                totalBytes: memory.total,
                usedBytes: memory.used,
                freeBytes: memory.available,
                usagePercent: Number(
                    ((memory.used / memory.total) * 100).toFixed(2)
                )
            },
            disks: disks.map(disk => ({
                filesystem: disk.fs,
                mount: disk.mount,
                totalBytes: disk.size,
                usedBytes: disk.used,
                usagePercent: disk.use
            })),
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error("Metrics error:", error.message);
        res.status(500).json({ error: "Unable to collect metrics" });
    }
});

app.listen(PORT, HOST, () => {
    console.log("--------------------------------");
    console.log("      BLOCKHOST NODE AGENT");
    console.log("--------------------------------");
    console.log(`Address: http://${HOST}:${PORT}`);
    console.log("Status: Running");
});
