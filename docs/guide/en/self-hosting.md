# Self-hosting and the local service

Your development computer runs the code, terminals, model clients, and approval controls. The desktop app manages a local service for you. You can start that service separately to connect your own host or process manager.

**Keep the local service on loopback.** It can control your development environment. Keep its port private and exclude `/ws`, `/mcp`, and `/product` from public reverse proxies.

## Run a relay for the phone

On a server with Docker Compose, start in the repository root. The relay runs in one container with one persistent volume. Both the desktop and the phone make outbound connections.

```sh
cd packages/pica-relay
docker compose up -d --build
docker compose ps
curl -fsS "http://127.0.0.1:${PICA_RELAY_PORT:-8787}/health"
```

Expect `{"ok":true}`. The host port defaults to `8787` on loopback. If the port is busy, run `export PICA_RELAY_PORT=18787` before starting the service. The `mail` volume at `/data` holds `relay.sqlite` and encrypted images. Back up the volume before an upgrade. `docker compose down` keeps the volume. Adding `-v` deletes undelivered content.

To run directly with Node.js 24, install dependencies with `pnpm install --frozen-lockfile` in the repository root. Choose a dedicated writable directory.

```sh
PICA_RELAY_DATA="$HOME/.pica-relay" pnpm --filter @pica/relay start
```

### Serve HTTPS and WSS

Configure a reverse proxy with a valid HTTPS certificate and forward traffic from a dedicated hostname to the loopback port. To share a hostname with a website, add this location to an existing HTTPS server block. The trailing slash removes the `/sync/` prefix. Adjust the upstream port to match your configuration.

```nginx
location /sync/ {
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    client_max_body_size 16m;
    proxy_read_timeout 120s;
    proxy_buffering off;
    proxy_request_buffering off;
    proxy_cache off;
    access_log off;
}
```

Set `PICA_RELAY_URL` to your HTTPS address including `/sync` and run `curl -fsS "$PICA_RELAY_URL/health"`. Enter the same address in the desktop's remote settings. Compare the fingerprints on both screens before approving projects and permissions. The health check covers HTTP. Pair a phone and receive a real receipt to verify the `/v1/wake` WebSocket upgrade and delivery.

The default app origins are `https://localhost` and `capacitor://localhost`. For custom app origins, set `PICA_RELAY_ORIGINS` to a comma-separated list of exact origins. Preserve the `Authorization` and `X-Pica-Expires-At` headers. Disable proxy and CDN caching and keep sensitive requests out of logs. Encrypted messages are limited to 256 KiB and encrypted objects to 16 MiB. Items become unreadable at expiry and stay available for at most 72 hours.

The relay stores ciphertext, routing identifiers, and expiry information. It can observe network addresses, sizes, and timing. It cannot decrypt conversations, screenshots, or decisions. Keep desktop data, device keys, and pairing codes off the server.

## Host updates for your Android builds

Pairing and app updates use separate addresses. You can keep using your existing app with a self-hosted relay. Set up an update feed only if you distribute your own Android builds.

1. Set `PICA_UPDATE_URL` to a direct HTTPS URL ending in `/latest.json`. Increase `PICA_VERSION_CODE` for every release. Follow the [native build instructions](../../../packages/mobile/README.md) and sign each build with the same release identity.
2. Upload the signed APK to a versioned directory. Keep the previous files available. Run `shasum -a 256 Pica-android.apk` on the final file, download it from the public endpoint, and compare both digests.
3. Publish `latest.json` last. Serve it with `Cache-Control: no-store`. Serve both files directly, without redirects. The APK can use `application/vnd.android.package-archive`.

| Field | Value |
| --- | --- |
| `versionCode` | Integer matching the APK and greater than the previous build number |
| `versionName` | String matching the APK version name exactly |
| `apkUrl` | Direct HTTPS URL for this build |
| `sha256` | SHA-256 digest of the signed APK in 64 lowercase hexadecimal characters |
| `changelog` | Plain text release notes shown on the phone |

Test the complete update on a phone with the previous build and a test pairing. If you find a problem, pause distribution. Phones already running the new build need a fix with a higher build number.

## Headless startup

Install the dependencies in the [Quickstart](quickstart.md), then build from the repository root.

```sh
pnpm build
```

If the desktop app is running, quit it from the application menu. Closing the window leaves the service running. The following startup check uses the system keychain and a fresh connection token.

```sh
PICA_DAEMON_TOKEN="$(node -p 'require("node:crypto").randomBytes(32).toString("base64url")')" \
  node packages/engine-adapter/dist/bin.mjs --port 0
```

The service reports its port when it is ready. Press `Ctrl+C` to stop it. To run a second instance, give it a separate directory with `--data-dir` and let each instance choose a port with `--port 0`.

## Connect your own host

Open an IPC channel when starting the child process. When the host receives `ready`, pass the port and token directly to the client from the same build. Log the startup outcome and keep the full message out of your logs.

| Item | Storage | Lifetime |
| --- | --- | --- |
| Connection token | Host process memory | Generate a new one at startup |
| Directory key | System keychain, or 32 raw bytes supplied by a trusted host through `--key-stdin` | Keep the same key for the life of the data directory |
| Projects and sessions | `~/.pica` by default, under the local account | Stop the service and back up the directory before upgrades |

## Shutdown and recovery

Cancel subscriptions, close the client, send `SIGTERM` to the local service, and wait for it to exit. Back up the entire directory. Keep recovery keys separate from that backup. The directory fingerprint includes its resolved path, so use the original path when testing a restore.

After restarting, check the project list, a recent conversation, an approved chapter, and a pair of screenshots. If the directory is busy, locate the original instance. If the key does not match, preserve the files and check the path and key source. See [Architecture and local data](architecture.md) for the storage layout.
