# Review & Live Canvas

Orbit is extending new member invitations from 24 to 72 hours. Existing links must keep their expiration dates, and revocation must still take effect immediately. Verify both the promise on screen and the server’s decision.

![Live Canvas in X-Ray view](/gallery/canvas-xray.webp)

## Capture the baseline

1. Open **Product → Canvas** and choose **Scan project**, or add a “Create invitation” scenario manually. Scanning uses your selected model. Review the inferred routes and source paths.
2. Create a change in the scenario. List existing expiration dates and revocation as constraints. Keep role changes out of scope. For a team review, approve a plan and bind it to the working thread.
3. In that thread’s preview, open the new invitation dialog as an admin. Choose **Capture**, select the scenario and change, and save **Before**. Record “Admin opens new invitation dialog” as the page state and “Valid for 24 hours” in the description.

> [!TIP]
> Put the repeatable steps in the page state and the value you expect to change in the description. You can then reuse the exact state for both captures.

## Review the patch and test the boundaries

Ask the agent to change only new invitation creation and the text on screen. Comment on the line that writes `expiresAt` in the diff and ask whether any existing records get rewritten. Run the project’s tests in the [built-in terminal](workbench.md) with a fixed clock.

| Case | Expected result |
| --- | --- |
| 24 hours after issuing a new invitation | Joining still succeeds |
| One second before 72 hours | Joining still succeeds |
| Exactly 72 hours or later | The server refuses access and the page shows an expired link |
| Existing and revoked invitations | Old deadlines stand and revocation blocks access immediately |

## Compare the same position

Return to the same URL in the same thread. Open the dialog as an admin again. Match the theme, viewport, pixel ratio, image dimensions, and scroll position. Select the original scenario and change, enter the same page state, and save **After**.

**Hold `Space` to see Before. Release to see After.** Compare the expiration text, then check that the API tests agree. If the comparison is missing, verify the URL and conditions, let both images load, and move focus out of the input. A new Before capture starts a fresh baseline. With only current evidence, review the live page and test results directly.

## Trace the impact in three views

- **Live**. Follow the connection from member management to invitation creation. Focus a reachable page and try it. API and CLI projects can show entry points, commands, and behavioral evidence.
- **X-Ray**. Inspect routes, source files, and connections. A changed or missing tracked file triggers **Recheck**. Verify the behavior and mark it manually to see **Verified**. Isolated nodes and lost connections have distinct indicators.
- **Timeline**. When history exists, drag the slider back to the point before the confirmation page appeared. Step forward to inspect the nodes, links, and evidence at that time. Playback leaves the working directory intact.

## Update the living product book

Choose **Check code changes** in the product menu. Under **Book**, review the proposed text against the implementation. Check that the extension applies only to new invitations, record the exceptions for old and revoked links, then edit or approve. Later scans propose revisions. Approved text stays in place until a person accepts a new version.

Use **Share / Export** to copy Markdown or export a single HTML file. To publish to team docs, [authorize an MCP tool](mcp.md) first.

## Collaborate with Pica Flow

Under **Workflows & rules**, customize planning, implementation, independent review, and verification roles and models per project. Implementation and review share a workspace in sequence by default so reviewers see uncommitted changes. The thread stays bound to the approved plan version even after a newer version is published.

Repeated corrections on the same topic in separate turns can trigger a rule proposal at the configured threshold (two by default). For example, “Test the exact expiration instant whenever a lifetime changes.” A person must approve a rule before it takes effect. You can disable or revoke it later.
