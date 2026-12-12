# Architecture and local data

One local service owns each Pica data directory. It manages projects, model sessions, and terminals while the desktop window is closed. When the window reconnects, it reads the current state and subscribes to new events.

## From a message to a run

1. The workbench assembles a message from your text, file references, line comments, and preview annotations. Attachments travel separately.
2. Electron's main process sends the command over a local connection. A receipt acknowledges the command. The run's subsequent events tell you whether the task succeeded.
3. The engine uses the model instance and workspace selected for the thread. It records approval requests, tool calls, output, and checkpoints. Reconnecting restores subscriptions without resending actions.

Pica uses the MIT-licensed T3 Code engine for model drivers, orchestration, terminals, Git, previews, and client state. The [upstream record](../../../vendor/t3-engine/UPSTREAM_SYNC.md) identifies the source revision and the changes Pica carries.

## What lives on disk

The default directory is `~/.pica`. Two databases hold the main application data.

| File | Contents |
| --- | --- |
| `orchestration.sqlite` | Projects, threads, runs, command receipts, and engine events |
| `pica.sqlite` | Product chapters, scenarios, links, plans, evidence, decisions, rules, and search indexes |

The product database tracks the last event it processed. After an interruption, startup replays the missing events. Before a backup, quit the app and verify the service has stopped. Back up the entire directory. A copy of a single database file can miss recent writes.

## Who can read what

The workbench and the page in the preview run in separate, isolated environments. The preview page has no direct access to project commands, Git, or approval controls. Agents receive task input and relevant context. Review screenshots, attachments, and code snippets before sending them.

The desktop connection and agent tools use separate credentials. The system keychain holds the directory key used for saved secrets. Protect the databases, conversations, and screenshots with your operating system account and disk security. The directory key is bound to the directory's resolved path, so moving a folder alone will not migrate credentials.

## How the phone connects

Each device keeps separate signing and encryption keys. Scanning the QR code gives the phone the desktop's public keys and a one-time pairing secret. Both devices calculate a short fingerprint. Compare every character and review the requested permissions before approving. The QR code expires after 60 seconds.

The phone syncs recent conversations from authorized projects. Each thread includes up to 24 visible messages from the latest 12 user turns, with up to 1,500 characters per message. Use the desktop for earlier history, raw tool output, and runtime approvals. The phone downloads screenshots when you open the corresponding review.

The relay receives ciphertext, with images encrypted separately. Network addresses, timing, and transfer sizes remain observable. **Submitted** means the phone saved your request. **Delivered** means the computer stored it. **Executed** means the requested action succeeded. When you start a task, this last receipt confirms dispatch to the local engine. Open the thread to see the agent's result.

### What each permission allows

| Permission | Actions |
| --- | --- |
| View | Browse authorized projects, recent conversations, and current evidence. Pairing requires this permission. |
| Review | Comment on, accept, or return the current change. If its source changes, check it again on the computer first. |
| Tasks | Start a task or continue a conversation using the project or thread's model and execution permissions. |
| Delivery | While online, check the source, destination, and commits, then confirm an action offered by the desktop. |

After you revoke access on the computer, it rejects new actions from that device. If you lose a phone, use your operating system's device protection features too. An offline device may still hold content it received before you revoked access.
