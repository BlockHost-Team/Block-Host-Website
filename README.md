# BlockHost Node Agent — starter

This is the first monitoring-only version of the custom BlockHost physical node agent.
It does not use Pterodactyl and does not yet create or control Minecraft servers.

## Requirements
- Node.js 20 or newer
- npm

## Install
From this folder, run:

```bash
npm install
```

Set `NODE_AGENT_TOKEN` to a randomly generated secret of at least 32 characters.
Do not commit the token to GitHub or put it in frontend JavaScript.

Linux/macOS example:

```bash
export NODE_AGENT_TOKEN='replace-with-a-long-random-secret'
npm start
```

PowerShell example:

```powershell
$env:NODE_AGENT_TOKEN = "replace-with-a-long-random-secret"
npm start
```

## Endpoints
The agent listens only on `127.0.0.1:3100` for now.

- `GET /api/health`
- `GET /api/metrics`

Both require this HTTP header:

```text
Authorization: Bearer YOUR_NODE_AGENT_TOKEN
```

Example local test:

```bash
curl -H "Authorization: Bearer YOUR_NODE_AGENT_TOKEN" http://127.0.0.1:3100/api/health
```

## Security note
Keep this starter bound to localhost. Do not expose port 3100 directly to the public internet.
Before connecting a remote BlockHost API, we will add a secure private connection and
a restricted command protocol. Never implement an endpoint that runs arbitrary shell
commands supplied by customers.
