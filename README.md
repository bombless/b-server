# B Server

Persistent cloud browser service for B Windows and B Android.

## Architecture

- TypeScript + Fastify control plane.
- One persistent Playwright Chromium context per profile, stored under `BROWSER_DATA_DIR`.
- Authenticated HTTP endpoints for navigation, input, screenshots, and page-text snapshots.
- Authenticated WebSocket control endpoint at `/v1/profiles/:profileId/events`.
- CDP is not exposed to clients. The agent-facing snapshot endpoint returns page text, never cookies or storage secrets.

## Current MVP scope

This is an early functional scaffold, not yet a production remote-browser product. The clients currently display periodic still screenshots; real-time WebRTC video/audio, robust touch/keyboard mapping, multi-user identity, device pairing, and production-grade session authorization are not implemented yet. The current token is a single shared bearer token and must only be used for private testing.

## Development

```bash
npm install
npx playwright install chromium
npm run dev
```

Set `BROWSER_DATA_DIR` to a persistent disk and set a long random `B_AUTH_TOKEN`. The server listens on port 8787 by default.

## Security and deployment

Browser profiles contain live login credentials. Use an encrypted persistent ECS data volume, TLS, non-root execution, restrictive security groups, and no privileged ECS instance role. Block access to cloud metadata and private control-plane networks at the host/network layer; arbitrary URL navigation must not become an SSRF path. Before exposing this service to multiple users, implement per-user/device authentication, profile ownership checks, audit logs, rate limits, and secure token rotation. Never log cookies, authorization headers, or page storage.

The Linux release includes a real x64 ELF Node.js runtime plus the TypeScript project's compiled JavaScript and dependencies in the matching tarball. Download the tarball for a runnable bundle; the standalone `.elf` is the runtime binary and is not a self-contained browser server. Chromium and its OS libraries remain runtime dependencies.
