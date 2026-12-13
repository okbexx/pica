# Mobile Companion

Your computer runs the project and models. Your phone can check evidence, reply in a thread, or confirm a delivery action offered by the computer. Start with one project and the smallest set of permissions needed to verify a receipt.

## Install the app

- **Android**. Install the signed release APK on Android 9 or later. Check its SHA-256 digest and use a current system WebView with Web Crypto support.
- **iOS**. Install Xcode, CocoaPods, and an iOS 16 or later simulator SDK. Install dependencies using the [source instructions](quickstart.md#source), then run `pnpm --filter @pica/mobile ios` from the repository root. For a physical device, open `packages/mobile/ios/App/App.xcworkspace` in Xcode, select your signing team and device, and run the app. See the [mobile build notes](../../../packages/mobile/README.md).

## Pair by QR code

1. On the computer, open **Settings → Engine, remote & storage → Remote & mobile**. If the service is unset, enter the HTTPS address of your [self-hosted relay](self-hosting.md). Choose **Pair phone**, select just Orbit, and generate a code.
2. Choose permissions on the phone and scan the code. Both devices calculate a 12-character hexadecimal fingerprint. Compare all three groups.
3. Confirm the fingerprint, projects, and permissions on the computer before approving. Cancel on any mismatch. Generate and scan a new code if the first one expires.

> [!WARNING]
> The QR code contains a one-time pairing secret valid for 60 seconds. Keep it out of shared screenshots, tickets, and logs.

## Grant access by project

Pairing requires View. Grant each of the other three permissions separately. View and Review are enough to check an invitation dialog.

| Permission | Allows | Limit |
| --- | --- | --- |
| View | Browse permitted projects, recent messages, and evidence | Older history and raw tool output stay on the computer |
| Review | Comment, accept, or request changes | Check again when evidence changes |
| Tasks & replies | Start tasks or reply in an existing thread | Uses the applicable model and execution permissions |
| Delivery | Confirm an action currently offered by the computer | Requires a live computer and a fresh check of source, target, and commit |

Revoke access from the computer’s device list at any time. The computer rejects new requests from that device. Offline copies may remain on the phone. If you lose it, also use the operating system’s device protection.

## Verify a receipt over cellular

Keep the computer awake and online. Turn off Wi-Fi on your phone. Open a review with a comparison, hold to see Before, then release to see After. Write “Please check the expiration dates of existing links” and tap **Save comment**. Open the receipt, then match the text against the project feedback on the computer.

![Three receipt states for an Android review comment](/gallery/mobile-receipt.webp)

| Status | What happened |
| --- | --- |
| Submitted | The phone saved the action locally. It survives going offline or closing the app. |
| Delivered | The computer stored the action and the phone received a signed receipt. |
| Executed | The computer performed the action. For a task, the engine accepted the work. Check the thread for the model’s result. |

If a receipt stays on Submitted or the computer appears asleep, wake the computer, check that Pica is running, and reconnect both devices. On conflict or expiry, review the latest evidence before deciding again. Handle high-risk approvals and secret entry on the computer.

## Update Android

Builds with an update source check at startup. You can also choose **Check for updates** in settings. Read the notes and select **Download and install**. Pica verifies the final APK’s SHA-256 digest, package name, signing certificates, version name, and increasing version code before asking the system installer for confirmation. You may need to allow installation requests from Pica the first time.

> [!IMPORTANT]
> If verification fails, keep the installed app and check the release source again. Uninstalling removes local pairing and pending actions. Changing the pairing service leaves the update source unchanged.
