# Connect a document service

For a local copy, open **Product → Book → Share / Export** and copy Markdown or export a standalone HTML file. To publish to a team document service, configure an MCP connector for that project.

## Set up a connector

1. Open **Settings → Preview & extensions**, select the project scope, and choose **Add MCP connector**.
2. Enter a name and the MCP endpoint supplied by the service. Use HTTPS for a remote endpoint. A loopback HTTP endpoint is also supported for local testing. Save credentials through **Access token** and keep them out of the URL.
3. Enable the connector and choose **Discover tools**. Grant sharing permission only to the tools you intend to use.
4. Open **Share / Export** in the book and check the destination and tool name. Sharing sends the whole book. Review its text, drafts, and references before confirming.

## A tool is installed but missing from the menu

Check that the connector is enabled, its token belongs to this project, and the tool has permission to receive documents. The tool must accept `markdown`. All required arguments must be covered by `markdown` and an optional `title`. If the service needs a workspace identifier, configure a destination on the connector side.

Pica checks the tool list again when you share. If a connection drops during publication, check the destination before retrying.

## Tools available to agents

The active thread determines which project receives a proposal. The agent can use `pica_propose_section` to submit a complete chapter, `pica_propose_scenario` to propose a node or link, and `pica_propose_feedback` to record feedback. People decide which changes to accept and which rules to enable.
