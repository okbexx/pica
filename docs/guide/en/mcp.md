# MCP & Integrations

For a review copy, open **Product → Book → Share / Export** and copy Markdown or save a standalone HTML file. Set up an MCP connector when you need to publish the whole book to a designated team space.

## Connect a documentation service

1. Open **Settings → Preview & extensions**, switch to the target project, and choose **Add MCP connector**.
2. Enter a name and the service’s HTTP MCP endpoint. Use HTTPS remotely. Local development permits HTTP on `localhost`, `127.0.0.1`, or `[::1]`. Omit credentials, query parameters, and fragments from the URL.
3. Save the token separately under **Access token**. Pica encrypts credentials and scopes them to the project, connector ID, and endpoint. Recheck authorization after changing projects or URLs.
4. Enable the connector and select **Discover tools**. Grant **Sharing permission** only to the publishing tool you need. Return to the book, verify the service, tool, and contents, then confirm.

> [!WARNING]
> Sharing sends the entire readable document to the selected service. Check the text, pending changes, and references first. Limit the token to the destination space. For an excerpt, copy Markdown and select the passage yourself.

## Sharing tool contract

The descriptor returned by `tools/list` must declare `markdown` and may declare `title`. Those two fields must satisfy all required arguments. Configure fixed destinations such as the space or parent page on the server. This tool descriptor meets the contract.

```json
{
  "name": "publish_document",
  "inputSchema": {
    "type": "object",
    "properties": {
      "markdown": { "type": "string" },
      "title": { "type": "string" }
    },
    "required": ["markdown"],
    "additionalProperties": false
  }
}
```

Pica rediscovers the tool before sharing and sends a title only if the descriptor declares it. Here is an example `tools/call` parameter object.

```json
{
  "name": "publish_document",
  "arguments": {
    "title": "Orbit",
    "markdown": "# Orbit\n\nNew invitations expire after 72 hours."
  }
}
```

## Troubleshoot discovery and publishing

| Symptom | Check |
| --- | --- |
| Discovery fails | Verify the HTTPS certificate, endpoint, token scope, and pagination of `tools/list`. |
| Discovered tool missing from Share | Confirm the project, enabled state, and tool grant. Check the spelling of `markdown` and look for extra required arguments. |
| Sharing times out | Check the destination for a new document first. Verify permissions and tool names before retrying to avoid duplicate posts. |

## What an agent can change

During an active turn, the agent reads authorized project context scoped to its thread. Product tools limit writes to proposals. External publishing grants are managed separately.

| Tool | Accepted proposal |
| --- | --- |
| `pica_propose_section` | A chapter ID, title, and full replacement draft. The approved text stays intact. |
| `pica_propose_scenario` | One scenario node or one connection between existing nodes. |
| `pica_propose_feedback` | Feedback and, for an explicit correction, a topic, suggestion, and scope. |

The host determines the project from the active thread. Tool arguments cannot switch projects, name an approver, or approve a rule. People review changes in the [book and canvas](workflows.md). See [PRODUCT-MCP.md](../../PRODUCT-MCP.md).
