# Pica

[简体中文](README.md)　·　[Quickstart](docs/guide/en/quickstart.md)　·　[Workflows](docs/guide/en/workflows.md)　·　[MCP](docs/guide/en/mcp.md)　·　[Architecture](docs/guide/en/architecture.md)　·　[Changelog](docs/guide/en/changelog.md)

Pica is an open-source desktop workspace for building software with coding agents. Review a patch line by line, try the result in a live preview, and keep a record of the product decisions you approve.

Open **Releases** for the Apple silicon disk image, Android APK and 50-second launch film. The Mac build has an ad hoc signature and no Apple notarization ticket. If macOS blocks it, use the source instructions below.

[![Orbit invitation changes and boundary checks in the Pica workbench](docs/design/gallery/workspace.png)](docs/design/gallery/README.md)

**Can someone join after an invitation expires?** In the Orbit example, new links last 72 hours while existing links keep their original deadlines. Trace creation and confirmation on the canvas, test the exact expiration instant in the terminal, and record the rule in the product book. [Follow the review workflow](docs/guide/en/workflows.md)　·　[Acceptance record](docs/ENGINE-ACCEPTANCE.md#桌面与产品)

## Run locally

Tested on an Apple silicon Mac. With Git, Node.js 24, pnpm 11, and the Xcode Command Line Tools installed, run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm desktop:dev
```

Start with the **30-second tour**. Rename the album button from “Done” to “Submit selection”, see the changed line in Git, and hold `Space` to see the original. The sample runs in a temporary project without a model account.

For your own code, choose **Open project**, then **New thread**. Select a configured provider and model under **Settings → Models & providers**. Model calls use your provider account and quota.

## Review your first change

1. **Point to the problem.** Open your app in **Preview** and choose **Annotate**. Add a note to a page element and bring the selection and screenshot into your draft. You can also start a comment from a line in the diff.
2. **Check the result.** Save before and after captures of the same page state for the same scenario and change. When the comparison appears, hold `Space` to see the original and release it to return to the revision.
3. **Record the decision.** Open **Product → Canvas** and choose **Scan project**. Review the proposed chapters under **Book**. Accept or edit the text, then use **Check code changes** when the implementation changes.

The local service stores its data in `~/.pica` by default. Agents receive the context they need for your task. Sharing a document with an external connector sends its contents to the service you authorize. Try a small project without sensitive data first.

## Review away from your desk

Scan the short-lived QR code in desktop settings. Compare the fingerprints and grant access to the projects you need. Hold a screenshot on your phone to see the original in place. When you leave a comment, the receipt shows when your computer receives it and when it saves your feedback. Starting tasks and delivering changes each require separate permission.

[Pairing and updates](docs/guide/en/mobile.md)　·　[Android and iOS projects](packages/mobile/README.md)　·　[Self-host a relay](docs/guide/en/self-hosting.md)

[![The live canvas connects album creation, invitations, photo selection, and the receipt](docs/design/gallery/canvas-live.png)](docs/design/gallery/README.md)

[See the web, command-line, and Android views in the screenshot gallery](docs/design/gallery/README.md)

## Verify a build

```sh
pnpm typecheck && pnpm test && pnpm build
```

`pnpm test` checks the engine manifest and product store. Run `pnpm test:e2e` separately to exercise the local service, Electron windows and system keychain in isolation. The [live engine checks](scripts/live-engine/README.md) require configured providers and consume model quota. See [Self-hosting and the local service](docs/guide/en/self-hosting.md) to run the engine without a desktop window.

Pica builds on the [T3 Code engine](vendor/t3-engine/UPSTREAM_SYNC.md). Pica's original code is available under the [MIT license](LICENSE). See [notices](NOTICE.md) for third-party code and assets.
