# 产品与 MCP

Pica 将模型提出的产品变更和人做出的决定分开保存。一个项目可以有多条线程。模型在哪条线程工作，就只能通过以下三个工具向所属项目提交提议。

## 给模型的提案工具

只有活动回合可以调用。调用参数不含项目、确认人或权限。工具返回成功代表建议已保存，采纳和授权由用户在工作台完成。

| 工具 | 输入 | 结果 |
| --- | --- | --- |
| `pica_propose_section` | 稳定的 `id`、`title` 和完整候选正文 `body` | 返回章节标识与修订号。已有确认正文时保留原文，另存待审建议。 |
| `pica_propose_scenario` | 每次只传 `node` 或 `link` | 提议一个场景，或连接当前项目中两个已存在的场景。 |
| `pica_propose_feedback` | `text`，明确纠偏时同时附带 `topic`、`suggestion`、`scope` | 保存反馈，返回 `seen` 和 `proposed`。同一回合重复提及同一主题只计一次。 |

例如，一个命令行工具将本地相册整理成可审阅的清单。模型读过命令入口后，可向 `pica_propose_scenario` 发送下列对象。

```json
{
  "node": {
    "id": "album-index",
    "title": "生成相册清单",
    "entry": "album index",
    "sourcePath": "src/commands/index.ts",
    "symbol": "buildIndex"
  }
}
```

登记源码时只给项目内普通文件的相对路径。Pica 比较登记文件的内容摘要，文件发生变化后提示复验。是否影响产品意图由模型结合源码和用户约束判断。再次反推同一章节时复用原有 `id`，便于用户对照原文与候选正文。

用户明确指出同一问题后，可用 `pica_propose_feedback` 记录纠偏。下面的例子把主题、建议和适用范围一起提交。

```json
{
  "text": "重建清单后，已选择的照片顺序变了。",
  "topic": "album-selection-order",
  "suggestion": "重建清单时保留用户的选片顺序。",
  "scope": "相册清单"
}
```

默认在两个不同回合出现同类反馈后提议规则。只有人确认才能进入规则账本。停用的规则可以重新启用，撤销则保留原始来源供查阅。

## 给外部工具的分享接口

外部连接器使用 MCP 的 HTTP 传输。远程端点使用 HTTPS，本机调试可用回环 HTTP。不要把认证信息放入 URL。连接器凭据通过单独的安全输入保存，按项目、连接器标识与端点隔离。

发现工具时，Pica 会初始化会话并读取 `tools/list` 的全部分页。要出现在分享菜单里，工具必须声明 `markdown` 输入，并且所有必填参数都能由 `markdown` 和可选的 `title` 满足。下面是兼容的工具描述示例。

```json
{
  "name": "publish_document",
  "description": "保存产品书",
  "inputSchema": {
    "type": "object",
    "properties": {
      "title": { "type": "string" },
      "markdown": { "type": "string" }
    },
    "required": ["markdown"]
  }
}
```

用户还需把该工具加入连接器的分享授权清单。发送时会再次检查它仍在服务端提供的工具列表中，并按声明提交正文和标题。没有安装或没有授权的外部目标不会出现在可用选项中。选择外部分享会将选中的人类可读文档发送给该服务，分享前请核对正文和目标。

## 本地验证

在仓库根目录完成构建后，运行 `node packages/engine-adapter/product-smoke.mjs`。测试使用临时项目、随机端口和只在本机运行的 MCP 接收端，覆盖工具发现、授权、跨项目隔离、实际写出 Markdown、禁用连接器及临时资源回收。它不会向真实外部服务发送文档。
