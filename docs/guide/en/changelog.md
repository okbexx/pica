# Changelog

v0.3.0 covers local development through remote review. Open existing projects directly and start product scans or phone pairing when you need them.

## v0.3.0 · Daily workbench

- An integrated title bar leaves more room for conversation. Settings include light and graphite themes, English and Chinese, project overrides, and on-device dictation.
- `⌘K` searches threads, projects, messages, and common actions. `⌘⇧J` opens Preview, `⌘D` shows the diff, and `⌘J` toggles the terminal. See the [shortcut reference](workbench.md).
- Work in parallel with local checkouts and Git worktrees. Queue follow-ups, steer, or interrupt. Approval requests and inbox items lead back to the originating thread.
- File references, line comments, and bilingual preview annotations appear in your draft. Closing the window keeps tasks running. Reconnecting restores state.

## Models and providers

- Connect Codex, Claude Code, Cursor SDK, Grok, OpenCode, Antigravity, Muse Code, Pi, ACP Registry, and custom OpenAI-compatible gateways. Supported instances offer official runtime installation in settings.
- Instance cards show versions, sign-in status, and channels. Search the composer picker by channel, model, or instance. Favorites appear first, with diagnostics and a settings link for unavailable connections.
- macOS cold starts restore the login shell environment within a time limit and merge `launchctl` and common tool paths. Ordinary direct turns without project context add no prompts, content blocks, or Claude submission hook. See [direct mode and troubleshooting](providers.md).

## Live Canvas and product book

- Live, X-Ray, and Timeline show current entry points, source verification, and historical evidence. Hold `Space` to see the baseline when matched captures are ready.
- Code scans create drafts for review. Later proposals preserve approved text. Copy Markdown, export HTML, or [authorize MCP sharing](mcp.md).
- Pica Flow supports project roles, versioned plan bindings, and review in the same workspace. Recurring corrections can become rule proposals for human approval. See the [review workflow](workflows.md).

## Mobile companion and self-hosting

- Android verifies APK updates before installation. iOS ships as an Xcode project. Pair by scanning a code, compare fingerprints, and grant view, review, task, and delivery permissions by project. Track offline actions through [three receipt states](mobile.md).
- Run the encrypted relay with Docker Compose or Node 24. Start the local service independently with `pica --headless`. See [deployment and recovery](self-hosting.md).

## Security and data isolation

- `~/.pica` isolates engine and product data. Two SQLite databases use an event cursor to recover projections. A directory key protects credentials. Desktop diagnostics are redacted and rotated.
- Preview pages run in a separate sandbox. Mobile messages and images are encrypted end to end. The relay retains ciphertext for up to 72 hours. See [architecture and data boundaries](architecture.md).

## Verify the release

Check diffs and comparisons in the [keyless tour](quickstart.md#try). Then use a separate project to verify model replies, worktree isolation, book revisions, and cellular receipts. Maintainers can follow the [acceptance record](../../ENGINE-ACCEPTANCE.md).
