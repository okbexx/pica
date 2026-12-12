import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { McpProtocol, McpServer, Tool, Toolkit } from "effect/ai";
import { HttpRouter, HttpServer } from "effect/http";

// 独立回环 MCP 接收 Markdown 并在临时目录生成文件。每次随机工具名，验证发现、授权和结果。
export async function checkConnector(product, projectId, other, root) {
  const tool = `save_${randomBytes(6).toString("hex")}`;
  const secret = randomBytes(32).toString("base64url");
  const file = join(root, "shared.md");
  const toolkit = Toolkit.make(
    Tool.make(tool, {
      parameters: Schema.Struct({ title: Schema.String, markdown: Schema.String }),
      success: Schema.Struct({ saved: Schema.Boolean }),
    }),
  );
  const handlers = toolkit.toLayer({
    [tool]: ({ title, markdown }) =>
      Effect.sync(() => {
        writeFileSync(file, `# ${title}\n\n${markdown}`, { flag: "wx" });
        return { saved: true };
      }),
  });
  const transport = McpServer.layerHttp({
    name: "本机文件导出",
    version: "1",
    path: "/mcp",
    protocols: [McpProtocol.v2025_06_18],
    allowSessionTermination: true,
  });
  const server = HttpRouter.serve(
    McpServer.toolkit(toolkit).pipe(Layer.provide(handlers), Layer.provideMerge(transport)),
    { disableLogger: true },
  ).pipe(
    Layer.provideMerge(
      NodeHttpServer.layer(
        () => {
          const listener = createServer();
          listener.prependListener("request", (request) => {
            assert.equal(request.headers.authorization === `Bearer ${secret}`, true, "缺少独立的连接器凭据");
          });
          return listener;
        },
        { host: "127.0.0.1", port: 0, gracefulShutdownTimeout: 0 },
      ),
    ),
  );
  await Effect.runPromise(
    Effect.gen(function* () {
      const { address } = yield* HttpServer.HttpServer;
      yield* Effect.promise(async () => {
        const connector = {
          id: "export",
          name: "本机文件",
          endpoint: `http://127.0.0.1:${address.port}/mcp`,
          enabled: true,
          shareTools: [],
        };
        const register = (...connectors) => product.configure({ projectId, patch: { connectors } });
        await register(connector);
        await product.setConnectorToken({ projectId, connectorId: connector.id, token: secret });
        const share = () =>
          product.share({ projectId, connectorId: connector.id, tool, title: "产品", markdown: "正文" });
        assert.deepEqual(await product.discover({ projectId: other }), []);
        assert.equal((await product.discover({ projectId }))[0].tools[0].share, false);
        await assert.rejects(share());
        const enabled = { ...connector, shareTools: [tool, "absent"] };
        await register(enabled);
        const [{ tools }] = await product.discover({ projectId });
        assert.deepEqual(
          tools.filter((t) => t.share).map((t) => t.name),
          [tool],
        );
        await share();
        assert.equal(readFileSync(file, "utf8"), "# 产品\n\n正文");
        await register({ ...enabled, enabled: false });
        assert.deepEqual(await product.discover({ projectId }), []);
        await assert.rejects(share());
        assert.equal(JSON.stringify(await product.preferences({ projectId })).includes(secret), false);
        await product.setConnectorToken({ projectId, connectorId: connector.id, token: null });
        await register();
      });
    }).pipe(Effect.provide(server), Effect.provide(NodeServices.layer), Effect.scoped),
  );
  console.log("外部 MCP 实时发现、密钥隔离、白名单与文件导出通过");
}
