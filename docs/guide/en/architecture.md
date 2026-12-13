# Architecture & Security

Pica uses a daemon-first architecture. The window displays state while a local service owns projects, threads, and terminals. Tasks can continue after you close the window. Quitting the app stops the service it manages.

![Engine, remote & storage settings](/gallery/settings-system.webp)

## Follow a request

1. The workbench passes text, file references, diff comments, and annotations to the host. Preview pages run in a separate sandboxed view without direct access to workbench file, Git, or approval APIs.
2. The host submits a command over loopback. The service resolves the workspace, model instance, and permissions for that thread. A command receipt precedes the result. Reconnecting restores subscriptions without replaying approvals or Git operations.
3. The MIT-licensed T3 Code engine provides drivers, orchestration, PTYs, Git, preview primitives, and client state. Pica supplies desktop integration, directory locks, credential encryption, product projections, and mobile connectivity. See [UPSTREAM_SYNC.md](../../../vendor/t3-engine/UPSTREAM_SYNC.md) for the baseline commit and changes.

## One directory, two databases

One service owns the default data directory, `~/.pica`. Pica leaves `~/.t3` alone. Import history from a separate exported copy. External model clients still use their own login settings.

| Path | Contents |
| --- | --- |
| `orchestration.sqlite` | Projects, threads, runs, command receipts, and engine events |
| `pica.sqlite` | Product book, scenarios, links, evidence records, versions, rules, device grants, and search index |
| `logs/daemon.log` | Timestamps, diagnostic categories, and known error codes. Mode `0600`, rotated to `.1` at 2 MiB |

The product store updates its projection, index, and cursor from committed events. If the process stops between database writes, startup resumes from the saved cursor. Search uses SQLite FTS5 with `trigram` and falls back to `LIKE` for Chinese queries shorter than three characters.

## Keys and backups

macOS Keychain holds the directory key. Each credential is encrypted with AES-256-GCM. The host connection token lasts one service lifetime. Model MCP tools use separate thread credentials. The workbench and guest pages each have access to a limited set of interfaces.

> [!IMPORTANT]
> Credential encryption covers managed secrets. Protect databases, conversations, and screenshots with account permissions and disk encryption. Check code and attachments before sending them to a model, and review screenshots separately before sharing.

Quit from the app menu and stop any standalone service using the directory. Once stopped, make an encrypted backup of the entire directory and secure access to the original key separately. The fingerprint binds the key to the real path. Restore to that path and check recent threads, approved chapters, and evidence. Back up project files and Git repositories separately. See [shutdown and recovery](self-hosting.md).

## What the relay can see

During [phone pairing](mobile.md), a one-time secret and mutual challenge establish trust. Each envelope uses RFC 9180 HPKE (X25519, HKDF-SHA256, AES-256-GCM) and a separate Ed25519 signing key. Large images use independent random keys carried inside protected messages.

The relay temporarily stores ciphertext. It can observe mailbox routing, network addresses, timing, and traffic volume. WebSocket only signals a wakeup. Recipients fetch, verify, persist, then delete the remote copy. Ciphertext expires within 72 hours, becomes unreadable immediately at expiry, and is cleaned up at startup and every minute. Expiration leaves data already saved on either device intact.
