# Review a change

Suppose a client needs to select up to 19 photos instead of seven. Their selection order must stay intact. The change affects validation, the page they see, and the product book.

## Capture the starting point

1. Choose **Product → Canvas → Scan project**, or add the selection scenario manually. Scanning uses model quota. If a request needs a decision, choose **Open thread** to inspect it.
2. Create a change for the selection scenario. Enter “Preserve selection order” under constraints and “Change album permissions” under out of scope. You can bind an approved plan version to the thread doing the work.
3. In that thread's live preview, select seven photos. Choose **Capture**, select the scenario and change, and choose **Before**. Enter “Visitor with seven photos selected” as the page state, add a caption, and save it as evidence.

## Make the change and check it

Ask the agent to raise the limit. You can queue a follow-up or use **Steer now** when the running provider supports it. A reviewer checking uncommitted edits needs access to the same checkout.

Check validation and ordering in the diff. Test selections of 7, 8, 19, and 20 photos in the terminal and verify their order. Return to the same page with seven photos selected. Keep the viewport, theme, scroll position, and state label identical, then save an **After** capture.

**Hold `Space` to see the original. Release it to see the revision.** If the comparison is missing, check that the thread, scenario, change, page state, and viewport match. Saving another **Before** capture starts a new comparison.

## Trace a change on the canvas

Open the selection page in the live canvas and pick a photo. Use the X-ray view to check whether the connection to the receipt page is intact and whether any source files need another look. On the timeline, move back to the step before the receipt page appeared, then advance one step. Names, connections and evidence follow the selected point in time. The history view is read-only. Return to the live canvas to continue editing.

## Update the product book

Choose **Check code changes** from the product menu. In **Book**, review the suggested revision. Check the new limit and make sure the description still covers selection order. Choose **Accept** or edit the text first. The approved version stays in place until you accept a revision.

To share the result, open **Share / Export** and copy Markdown or export a standalone HTML file. To send the book to another service, [configure and authorize a connector](mcp.md).

## Choose who reviews the work

In **Settings → Workflows & rules**, select a single model or customize the roles in Pica Flow. A copy edit may need only one person. A change to how the app writes data may warrant an independent reviewer.

Repeated corrections can lead to a suggested rule. It becomes a project rule only when you accept it. Disable a rule for a temporary exception or revoke it when it no longer applies.
