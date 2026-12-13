# Models & Providers

Press `⌘K` and search for **Models & providers**. Connect an account, then choose the default model for your project.

> [!TIP]
> Identical model names can appear on different channels. Check the instance and channel before starring a model so team requests go to the right account.

![Models & providers settings](/gallery/settings-providers.webp)

## Choose a connection

| Driver | Connection | First steps |
| --- | --- | --- |
| Codex | Local CLI | Sign in. If **Install official runtime** appears, install it here and refresh. |
| Claude Code | Claude Agent SDK and local client | Sign in through the separate window or set an Anthropic key. |
| Cursor SDK | SDK | Set the Cursor API key for this instance. |
| Grok | Local CLI | Sign in or set an xAI key. |
| OpenCode | CLI or HTTP service | Sign in locally or enter the server URL and password if required. |
| Antigravity | ACP | With no binary path set, supported installations offer **Install official runtime**. Wait for download, extraction, and verification, then authenticate. |
| Muse Code | Local CLI | Check the executable path and sign in through the login window. |
| Pi | Local CLI | Run `/login` in the sign-in terminal and select an account. |
| ACP Registry | Registry or local command | For a configured agent instance, check the agent ID or local command and its authentication method. |
| OpenAI-compatible gateway | Custom API base URL | Set the key separately and refresh to discover models. Clear the key before changing the URL, then authorize again. |

The gateway reads model IDs from `GET /models` and streams replies from `POST /chat/completions` under the base URL. To route Anthropic models through it, the server must expose this OpenAI-compatible API. For a Messages-only service, use Claude Code with a supported account. Image and tool support depend on the upstream service.

## Add instances and manage models

1. Under **Global**, choose **Add instance**. Select a driver and give connections distinct names such as Studio and Team. Sign in or set a key, then check the executable or server URL in the advanced connection settings.
2. Choose **Refresh models**. Expand the card to see models by channel. With six or more models, search by name, ID, or channel. Click a star to pin a favorite in the [workbench picker](workbench.md).
3. Where manual entry is available, enter the exact model ID from the service. Antigravity and compatible gateways rely on discovery. Adding an ID grants no additional access.
4. Set the default model and reasoning level. Switch to the project scope to override just its defaults and enabled instances. Reset an override to inherit global settings. Existing threads keep their selection. New threads prioritize ready models.

## What direct mode sends

Choose **Direct** under **Workflows & rules**. For an ordinary single-model turn with no project definition, active rules or memories, bound plan, checks, built-in task, or subtask, Pica adds no prompts, content blocks, or Claude `UserPromptSubmit` hook. The upstream driver keeps its native request format.

> [!NOTE]
> Pica Flow, product scans, and bound plans add instructions and relevant material as needed. Project data travels separately from instructions. Creating a book alone won’t attach it to every turn. Upstream client settings, terms, and limits still apply.

## Commands missing after a Finder launch

At launch, login shells share a five-second budget. Pica reads only selected variables such as paths, proxies, certificates, locale, and SSH agent settings. On macOS it also queries `launchctl` for `PATH` and a missing `SSH_AUTH_SOCK`, then merges existing paths and common Homebrew and nvm directories. Interactive startup prompts can exhaust the time budget.

```bash
command -v codex
codex --version
tail -n 40 ~/.pica/logs/daemon.log
```

## Troubleshoot by symptom

| Symptom | What to check, in order |
| --- | --- |
| Instance missing from the picker | Check global and project switches, clear the search, then look under **Unavailable**. |
| Executable or model missing | Check the path, execute permission, and version in a terminal. Set an absolute path if needed. Quit and reopen Pica, refresh, and check the model ID. |
| Session expired | Verify the instance and channel. Sign in again through the separate window. For gateways, check the base URL, key, and model access. |
| `Provider turn failed` | Read the code on the failure card. Check quota, proxies, certificates, and directory permissions. Check for partial writes before retrying with a short read-only question. |
| Failure persists after restart | Match timestamps in `daemon.log` and `daemon.log.1`. Check paths for `ENOENT`, permissions for `EACCES`, and connectivity for timeouts. Review diagnostics before sharing. |

Desktop logs retain diagnostic categories and known error codes. Each file is capped at 2 MiB, with one previous file retained. See [Architecture & Security](architecture.md).
