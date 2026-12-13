# MCP 与团队集成

只需要审阅副本时，在「产品 → 文档 → 分享 / 导出」复制 Markdown，或将单文件 HTML 保存到本地。需要将整本产品书发送到固定团队空间时，再配置 MCP 文档连接器。

## 连接团队文档服务

1. 打开「系统设置 → 预览与扩展集成」，切到目标项目作用域，选择「添加 MCP 连接器」。
2. 填名称和服务的 HTTP MCP 端点。公网必须用 HTTPS，本机调试允许 `localhost`、`127.0.0.1` 或 `[::1]` 上的 HTTP。地址中不要带账号、查询参数或片段。
3. 展开「访问令牌」单独保存 Access Token。凭据加密存储，按项目、连接器标识和端点隔离。切换项目或更换地址后重新核对授权。
4. 启用连接器，点「发现工具」。只给目标发布工具开启「分享许可」。回到产品书核对服务、工具和内容，再确认分享。

> [!WARNING]
> 外部分享会将整份可读文档交给目标服务。先检查正文、待审内容及引用，给令牌限定可写空间。只想分享一段时，复制 Markdown 后手动摘选。

## 分享工具契约

服务在 `tools/list` 返回的描述必须声明 `markdown`，可以声明 `title`。所有必填项都必须由这两个字段满足。将空间、父页面等固定目标配置在服务端。下面是可被识别的工具描述。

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

分享时，Pica 会重新发现工具。仅当描述中有 `title` 才会发送标题。下面是一次 `tools/call` 的参数示例。

```json
{
  "name": "publish_document",
  "arguments": {
    "title": "Orbit",
    "markdown": "# Orbit\n\nNew invitations expire after 72 hours."
  }
}
```

## 排查连接和重复发布

| 现象 | 检查 |
| --- | --- |
| 发现失败 | 核对 HTTPS 证书、端点、令牌作用域以及服务是否正确返回分页的 `tools/list`。 |
| 能发现，分享菜单里没有 | 确认项目、启用状态与工具许可，检查 `markdown` 拼写和额外必填参数。 |
| 分享超时 | 先查目标空间是否已生成文档，核对权限与工具名是否变化，再决定是否重试，避免重复发布。 |

## Agent 可以改什么

模型在活动回合内按线程读取获准的项目上下文。产品库接口把写入限定为提议，外部发布许可单独管理。

| 工具 | 可以提交的内容 |
| --- | --- |
| `pica_propose_section` | 章节 ID、标题和完整候选正文。原定稿保留。 |
| `pica_propose_scenario` | 一个场景节点，或两个现有节点间的一条连线。 |
| `pica_propose_feedback` | 反馈，以及明确纠偏时的主题、建议和作用域。 |

宿主从当前线程确定项目。模型不能通过这些参数切换项目、指定确认人或自行批准规则。人类在[产品书与画布](workflows.md)里审阅。详见 [PRODUCT-MCP.md](../../PRODUCT-MCP.md)。
