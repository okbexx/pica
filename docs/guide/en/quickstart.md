# Your first project

Pick a small project you know well. A single web page, a command, or a test you can run on its own is enough. Start with one behavior you can verify yourself.

## Install from the Mac disk image

The disk image supports Apple silicon Macs running macOS 13 or later. Run `shasum -a 256 Pica-mac-arm64.dmg` and compare the full digest with the release page. Open the disk image, drag Pica to Applications, eject the image, then launch Pica.

Check the signing details for your release. An ad hoc build has no Apple notarization ticket and macOS may block the download from opening. In that case, follow the source instructions below. See the [packaging and signing guide](../../../packages/desktop/mac/README.md) for build options.

## Start the desktop app from source

Install Git, Node.js 24, pnpm 11, and the Xcode Command Line Tools on your Mac. Building the local dictation helper requires the macOS 14 SDK or later. Run these commands from the repository root. The first run downloads dependencies and Electron.

```sh
pnpm install --frozen-lockfile
pnpm desktop:dev
```

Pica starts a local service and opens a window. Closing the window keeps active tasks running. Quit Pica from the application menu to stop the service.

Install the `pica` command under **Settings → Engine, remote & storage → Command line** to run `pica --headless` from a terminal. Only one service can use a data directory at a time. Quit the desktop app before switching to headless mode.

## Try it without an API key

Open the **30-second tour** and select two photos. Choose **Annotate** and point to the button below the photos. Add a note about what the button should do. Enter “Submit selection” as the button label and choose **Apply rename**.

The left pane shows the Git diff. Hold `Space` to see the original button and release it to see the new label. Choose **Reject** to try another name or **Accept** to keep the change for this session. Exiting the tour removes the temporary project. This exercise runs locally without a model account.

## Open your project

1. Choose **Open project** and select the root of your codebase.
2. Open **Settings → Models & providers** and expand the instance you want to use. If your provider supports sign-in, Pica opens a separate window for authorization. If you just signed in through its local client, choose **Refresh models**.
3. Choose **New thread**, then select a model and a workspace. **Local** uses your current checkout, including uncommitted edits. **New worktree** starts from the selected revision and keeps the new work separate.

For the first turn, ask a question about the code. In an album project, you might ask the following.

> Once I create an album, where do visitors choose photos? Trace the flow to the code that handles submission. List the files and functions, and leave the code unchanged.

If an approval card appears, check the operation and its target before deciding. A command printed in an agent's reply is just text.

## Verify a result

Open **Terminal** on the right and run the start or test command from your project's documentation. For a web app, enter the development server's address in **Preview**. For a command-line tool, check the output in the terminal.

Choose **Annotate** in the preview, select an element, and describe what you want to change. Review the note and screenshot in your draft before sending. To reference code, select a line in the diff and add a comment.

## Review a change from your phone

Install the Pica APK on Android. On iPhone, use the [mobile build instructions](../../../packages/mobile/README.md) to choose your own team in Xcode and install the app.

1. On your computer, open **Settings → Engine, remote & storage**. Select the projects your phone can access and generate a pairing code. If you built the app without a default service URL, enter your [self-hosted service address](self-hosting.md) first.
2. On your phone, choose permissions and scan the code. Read and review access are enough to check a change. Starting tasks and delivering changes each require separate permission.
3. Compare all 12 characters of the fingerprints. Review the projects and permissions before approving on your computer. Cancel if the fingerprints differ. The code expires in 60 seconds and contains a one-time secret. Keep it private.
4. Keep your computer awake and online. On your phone, open a conversation with a change to review. Once both captures have loaded, press and hold to see the original. Release to see the revision.

**Submitted** means the phone saved your request. **Delivered** means your computer stored it. **Executed** means your computer carried out the action. For a new task, open the conversation to follow the agent's progress. To revoke access, remove the phone from the device list on your computer.

### Check the connection over cellular

Turn off Wi-Fi on the phone and reopen the project over cellular. Open a thread with a review, write a short comment, and choose **Save comment**. Open the receipt. When it reaches **Executed**, check the original text in the project's feedback on your computer. The devices can use different networks. You can keep inbound ports closed on the computer.

If the phone says **Computer asleep**, wake the computer and check that Pica is running. Pending comments stay on the phone until it reconnects. If the evidence has changed, review the new comparison before accepting. For a merge or push, check the source, destination, and commit IDs separately.

### Update the Android app

Open settings on the phone and select **Check for updates**. When an update is available, read the notes and choose **Download and install**. Android may ask you to allow Pica to request installations. Return to the app, confirm the update in the system installer, then check the build number in parentheses in settings.

If verification fails, keep the installed version and check again later. Uninstalling removes the pairing and any unsent work from the device. Maintainers distributing their own builds should keep the same signing identity across releases. See the [mobile build instructions](../../../packages/mobile/README.md).

## If the model list is empty

Check that the provider's local client is installed and signed in, then verify that the instance is enabled. Model calls use your provider account and quota. Opening a project does not start a product scan.

Next, read [Review a change](workflows.md) or [Architecture and local data](architecture.md).
