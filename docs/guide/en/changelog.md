# Changelog

## 0.3.0

### Daily work

- Try the 30-second tour without a model account. Rename a button in a local album, inspect the Git diff, hold to compare, and decide whether to keep the change.
- Open several projects and work in the root checkout or a separate Git worktree. The inbox takes you back to threads that need an answer, permission, or review.
- Reference a file, comment on a line in a diff, or select an element on a running page. Check the references and cropped screenshot in your draft before sending.
- Closing the window keeps threads and terminals running. Reconnecting restores their state. Quit from the application menu to stop the local service.

### Product review

- Scan an existing project for chapters, scenarios, and connections. Later changes appear as proposals. The last approved text stays in place until you accept a revision.
- Inspect pages and command-line entry points on the canvas. Open a scenario to review its evidence. Hold `Space` to compare paired captures taken under the same conditions.
- Bind an approved plan to a thread to preserve its constraints and exclusions. Repeated corrections can produce a suggested rule that you review before it takes effect.

### Settings and data

- Use `⌘K` to find a thread. Switch between English and Chinese, choose light or graphite mode, and filter model lists from the keyboard.
- Override global preferences for one project, edit workflow roles, schedule tasks, and authorize sharing tools. Import conversation history from an exported copy.
- The local service uses its own directory at `~/.pica`. You can start with an empty workspace. See [Architecture and local data](architecture.md) for information about backups and credentials.

### Phone and self-hosting

- Pair your phone by scanning a code. Select projects and grant separate permissions to read, review, dispatch tasks, or deliver changes. Keep the latest conversation, review images, and pending actions on the phone.
- Android checks for new releases in the app and verifies the digest, signature, and version before opening the system installer. The iOS project includes Xcode build instructions.
- Run a [self-hosted relay](self-hosting.md) with Docker Compose. Messages and images are encrypted before upload and expire within 72 hours.

See the [engine verification guide](../../ENGINE-ACCEPTANCE.md) for the steps to reproduce the local checks.
