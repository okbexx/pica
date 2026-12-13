# Workbench & Shortcuts

Work on Orbit invitations and Console alerts in parallel. Switch threads on the left, chat in the center, and inspect results on the right.

## Choose a working directory

Open the project folder, start a thread, and check the branch before sending.

| Location | Code available | Best for |
| --- | --- | --- |
| Local | Current checkout, including uncommitted edits | Continuing work or reviewing a local patch |
| Separate Git worktree | Selected base without local edits | Parallel experiments, branch fixes, or dependency changes |

> [!IMPORTANT]
> Two local threads can write to the same file. Review uncommitted edits after the developer finishes. For an isolated review, commit first and select that base.

## Switch models in the composer

Click the model name and type `Team Codex` to match both terms. You can also search by model ID, channel, or instance. Favorites appear first, followed by provider groups. A check marks the current model. A nearby control adjusts reasoning effort when supported.

![Model picker in the composer](/gallery/composer-model-picker.webp)

**Unavailable** condenses each affected instance into one row with a reason, such as a missing installation, expired login, or connection failure. Open settings from the bottom of the picker, follow the [connection guide](providers.md), and refresh. Instances disabled for this project are hidden.

## Inspect code and pages in context

- **Preview**. Start the development server and open the page. Choose **Annotate**, select an element, and describe the expected behavior. Annotation controls follow the workbench’s English or Chinese locale. Check the crop, text, and element hints in the draft before sending.
- **Diff**. Expand a changed file and comment on a line. At the `expiresAt` comparison, ask “Should we reject a link at the exact expiration time?” The draft carries the line reference with your question.
- **Terminal**. Run `git status --short` in the built-in PTY to confirm the checkout, then run the project’s checks. Commands you type run directly in that working directory.

## Handle approvals and follow-ups

Choose a default permission policy under **Workflows & rules**. Start with **Approval required**. Review the target, arguments, and potential writes on a command card before choosing **Allow once** or declining. Commands in an agent’s reply are plain text. Use the dedicated secret prompt for sensitive values.

Follow-ups queue by default. Leave an extra acceptance criterion for the next turn, or choose **Steer now** on supported turns to correct course. Use **Interrupt** to stop work, then check the diff for edits already on disk. Return to outstanding requests across projects through **Inbox**.

## Command palette

Press `⌘K` to search threads, projects, or messages. You can also open a project, start a thread, or jump to settings. If you remember `expiresAt` but forgot the thread title, search for the field in message snippets.

![The ⌘K command palette](/gallery/command-palette.webp)

## Mac shortcut reference

These are the default bindings. Check **Settings → Shortcuts** and menu hints for overrides. If the terminal has focus, hide it with `⌘J` before using other workbench shortcuts.

| Shortcut | Action |
| --- | --- |
| `⌘K` or `⌘⇧F` | Open the command palette |
| `↑` / `↓`, `Enter`, `Esc` | Move, select, or close in the palette or model picker |
| `⌘N` or `⌘⇧O` | Start a thread in the current project |
| `⌘⇧[` / `⌘⇧]` | Previous / next thread in this project |
| `⌘B` | Toggle the project sidebar |
| `⌘⌥B` | Open Preview or hide the current right panel |
| `⌘⇧J` / `⌘D` / `⌘J` | Toggle Preview / Diff / Terminal |
| `⌘⇧X` / `⌘⇧G` | Start a worktree thread / open Git actions |
| `@`, `↑` / `↓`, `Tab` or `Enter` | Find, choose, and mention a file. `Esc` closes suggestions |
| `Enter` / `⇧Enter` | Send by default / insert a line break. `⌘Enter` or `Ctrl+Enter` also sends |
| `↑` / `↓`, `Esc` | Move between diff lines or cancel a comment being edited |
| `⌘⇧P` / `⌘⇧L` | Switch between Threads and Product / cycle available canvas views |
| Hold `Space` | Show the original in a ready [comparison](workflows.md). Release to return to the revision |
| `⌘,` / `⌘F` | Open settings / search within settings |
| `Esc` | Close settings, clear a canvas selection, or dismiss an overlay |
| `⌘W` / `⌘Q` | Close the window and keep tasks running / quit the app |
