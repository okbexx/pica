# Quickstart

Try a review in the built-in tour, then open your own code. Start by tracing one behavior you can verify independently before asking the agent to change it.

## Install on a Mac

The disk image requires Apple silicon and macOS 13 or later. Download `Pica-mac-arm64.dmg`, run this command in your downloads folder, and compare all 64 characters with the SHA-256 digest on the trusted release page.

```bash
shasum -a 256 Pica-mac-arm64.dmg
```

Once the digest matches, open the DMG, drag Pica to Applications, eject the image, and launch the app.

> [!WARNING]
> Ad hoc builds lack Apple notarization. If macOS blocks the first launch, verify the source and digest before choosing **Open Anyway** for Pica in **System Settings → Privacy & Security**. You can also build from source. Keep Gatekeeper enabled system-wide.

## Start the desktop app from source

Install Git, Node.js 24 (the repository pins 24.21.0), pnpm 11, and Xcode Command Line Tools. The native voice component needs the macOS 14 SDK or later. Run this from the repository root.

```bash
pnpm install --frozen-lockfile && pnpm desktop:dev
```

The first build downloads Electron. Closing the window leaves tasks and terminals running. Choose **Quit Pica** in the app menu to stop the local service.

In the installed app, open **Settings → Engine, remote & storage → Command line** and install `pica`. Add `~/.local/bin` to `PATH`, quit the desktop app, and run `pica --headless`. Each data directory supports one running service.

## Try it without an API key

Open the **30-second tour**. Select photos in the sample album, annotate the **Done** button, and rename it to **Submit selection**. Check the Git diff. Hold `Space` to see the original and release it to see the new label. Sending the change back restores the file. Accepting it stages the change. Leaving the tour removes the temporary project. No model calls are made.

## Verify a first turn in your project

1. Choose **Open project** and select the code root. Scanning starts only when you request it.
2. Open **Settings → Models & providers**, enable an instance, sign in or set a key, then refresh its models. Requests use that account and quota.
3. Return to the project, choose **New thread**, pick an available model, and select **Local**. For Orbit’s member invitations, start with a question like this.

> Trace an invitation from the creation endpoint to the check that admits a new member. Where do we store the expiration time? List the files and functions. Leave the code unchanged.

When an approval card appears, check the command, working directory, and write scope. Grant permission only on the host’s card. Open the terminal on the right, run the project’s existing tests, and try an expired link in Preview. Ask for a small copy change, inspect the diff, and rerun the tests.

## Where to go next

| Goal | Guide |
| --- | --- |
| Connect an account or internal gateway | [Models & Providers](providers.md) |
| Work in parallel and learn shortcuts | [Workbench & Shortcuts](workbench.md) |
| Check results away from your desk | [Mobile Companion](mobile.md) |
| Host a relay or run the engine separately | [Self-hosting & Headless](self-hosting.md) |
