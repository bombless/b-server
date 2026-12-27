# B Server

Persistent cloud browser service for B Windows and B Android.

## Architecture

- TypeScript + Fastify control plane.
- One isolated persistent Chromium context per account/profile, stored under `BROWSER_DATA_DIR`.
- Playwright controls the browser; CDP is available only on loopback.
- WebSocket control channel for navigation, input, and status.
- WebRTC video is the intended remote-display transport. Do not expose raw CDP to clients.
- Agent API exposes constrained browser actions and page snapshots without returning cookies or storage secrets.

## Development

```bash
npm install
npx playwright install chromium
npm run dev
```

Set `BROWSER_DATA_DIR` to a persistent disk (for ECS, mount a dedicated encrypted data volume). Set `B_AUTH_TOKEN` before exposing the service.

## Security

Use TLS, per-device credentials, profile-level authorization, rate limits, and audit logs. Never log cookies, authorization headers, or page storage. Treat each profile as a password vault. Do not use this service to bypass access controls or platform restrictions.

## Deployment

The ECS deployment must persist `BROWSER_DATA_DIR` across restarts and run Chromium with a non-root user. The release workflow builds Linux x64 artifacts; Chromium and its system libraries remain runtime dependencies.
