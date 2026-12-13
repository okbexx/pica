# Self-hosting & Headless

Remote review needs an encrypted relay reachable from both devices. Running tasks without a desktop window only needs the local engine. Deploy these services independently.

> [!WARNING]
> Expose only the relay. The development engine can write to your workspace and must stay on loopback. Keep its `/ws`, `/product`, `/mcp`, and listening port off public reverse proxies.

## Run the relay with Docker Compose

Start in the repository root on the server.

```bash
cd packages/pica-relay
docker compose up -d --build
docker compose ps
curl -fsS "http://127.0.0.1:${PICA_RELAY_PORT:-8787}/health"
```

A response of `{"ok":true}` confirms HTTP health. The host binds to `127.0.0.1:8787` by default. Set `PICA_RELAY_PORT` before startup if needed. The `mail` volume at `/data` holds `relay.sqlite` and `objects/`. Stop the service and back up the whole volume before upgrading. Preserve it during rebuilds. `docker compose down -v` deletes undelivered content.

## Run directly on Node 24

Alternatively, run these commands from the repository root with a dedicated writable directory for one process. Choose this or Compose to avoid sharing ports or storage.

```bash
pnpm install --frozen-lockfile
PICA_RELAY_DATA="$HOME/.pica-relay" pnpm --filter @pica/relay start
```

## Configure HTTPS and WSS

Add this location to an Nginx HTTPS server with a valid certificate. The trailing slash on `proxy_pass` strips the `/sync/` prefix. Use the actual relay port and preserve the request headers.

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

1. Preserve `Authorization` and `X-Pica-Expires-At`. Disable caching and sensitive request logs at the CDN and proxy. Rate-limit public writes. `PICA_RELAY_ORIGINS` accepts comma-separated exact origins, defaulting to `https://localhost,capacitor://localhost` for both HTTP and WebSocket.
2. Check the configuration with `nginx -t`. Once active, set `PICA_RELAY_URL` to the HTTPS URL ending in `/sync` and run `curl -fsS "$PICA_RELAY_URL/health"`. Enter that URL in desktop remote settings. Verify a [cellular receipt](mobile.md) and confirm the `/sync/v1/wake` upgrade at the proxy.
3. Limits are 256 KiB per message and 16 MiB per object. Each mailbox holds up to 1,024 items and 128 MiB. The instance holds up to 65,536 items and 1 GiB. Storage exhaustion returns `429`. Content expires within 72 hours and is immediately inaccessible at expiry. Cleanup runs at startup and every minute. Retrying identical ciphertext never extends its lifetime.

## Host Android updates

Only APK distributors need an update source. At build time, set `PICA_UPDATE_URL` to a direct HTTPS manifest URL and increment `PICA_VERSION_CODE` for each release. Follow the [native build notes](../../../packages/mobile/README.md), sign with the same release identity, then calculate the digest. The domain and digest below are examples.

```json
{
  "versionCode": 300,
  "versionName": "0.3.0",
  "apkUrl": "https://example.org/downloads/0.3.0/Pica-android.apk",
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "changelog": "Review invitations and check delivery receipts."
}
```

| latest.json field | Requirement |
| --- | --- |
| `versionCode` | Positive integer greater than the installed code and equal to the APK’s code |
| `versionName` | Exact version name in the APK |
| `apkUrl` | Direct HTTPS URL to the signed package, without redirects |
| `sha256` | The 64 lowercase hexadecimal characters from `shasum -a 256` on the final APK |
| `changelog` | Plain-text release notes shown in the app |

Upload the APK first, download it to verify its digest, then replace `latest.json` atomically. Serve the manifest directly over HTTPS without redirects and honor the cache policy below at the CDN. Test the upgrade on a paired device running an older build. If needed, pause distribution and issue a fix with a higher version code for devices already updated.

```nginx
location = /downloads/android/latest.json {
    add_header Cache-Control "no-store" always;
    try_files $uri =404;
}
```

## Headless operation and IPC

Install the [command-line tool](quickstart.md#source) and put `--headless` first. To use the default `~/.pica` directory, quit from the app menu before running `pica --headless`. For concurrent desktop use, choose a separate directory and let the system allocate a port.

```bash
pica --headless --data-dir "$HOME/.pica-service" --port 0
```

For a custom host, run `pnpm build` at the repository root, then use Node’s `fork` with IPC enabled. Pass the `port` and `token` from `ready` directly to `client.mjs` from the same build. This example shows connection and shutdown order.

```typescript
import { fork } from "node:child_process";
import { connect } from "./packages/engine-adapter/dist/client.mjs";

const daemon = fork("./packages/engine-adapter/dist/bin.mjs", ["--port", "0"]);
daemon.once("message", async (ready: { type: string; port: number; token: string }) => {
  try {
    if (ready.type !== "ready") throw new Error("Unexpected IPC message");
    const client = await connect(ready);
    await client.close();
  } finally {
    daemon.kill("SIGTERM");
  }
});
```

| Credential | Storage and rotation |
| --- | --- |
| Connection token | Regenerate on every start. Keep it in host memory and never log the full ready message. For the standalone source entry without IPC, supply `PICA_DAEMON_TOKEN` using at least 32 random bytes encoded as unpadded base64url. |
| Directory key | Keep it in macOS Keychain. Without a keychain, pass exactly 32 raw bytes via `--key-stdin` and close the pipe. Reuse that key when restarting the same directory. |
| Pairing secrets and release signing keys | Keep these on devices and with the distributor respectively. Keep them off the relay. |

## Shutdown and recovery checklist

1. Unsubscribe and `close()` the client. Send `SIGTERM` to the service or press `Ctrl+C` in the foreground and wait for exit.
2. Back up the entire data directory and secure the recovery key separately. Restore to the original real path and check permissions. If the directory is busy, find and stop its owner normally. Leave the lock and databases intact.
3. Check projects, the latest thread, approved chapters, and one comparison pair. On key mismatch, preserve existing files and verify the real path and key source. See [standalone operation](../../HEADLESS.md) and [data boundaries](architecture.md).
