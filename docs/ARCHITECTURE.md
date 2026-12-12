# Pica 架构索引

从一次屏幕操作追到数据落盘，可以从下表找入口。产品与工程约束以[开发宪法](./CONSTITUTION.md)为准。第一次使用请看[快速开始](guide/zh/quickstart.md)。

## 从一次操作读代码

| 操作 | 入口 | 关键边界 |
| --- | --- | --- |
| 在工作台发出一条消息 | [工作台](../packages/workbench/src/main.tsx) → [桌面契约](../packages/desktop/src/contract.ts) → [引擎客户端](../packages/engine-adapter/src/client.ts) | 对话与审批使用引擎的事件和请求。预览网页没有工作台权限。 |
| 打开项目并恢复历史 | [启动装配](../packages/engine-adapter/src/daemon.ts) → [产品库事件消费](../packages/product-store/src/events.ts) | 产品投影、索引与消费游标在同一个事务提交。 |
| 采纳产品书建议 | [产品书](../packages/workbench/src/product/Book.tsx) → [产品接口](../packages/engine-adapter/src/product-router.ts) → [产品库](../packages/product-store/src/index.ts) | 采纳操作带上审阅时的版本。新提案到达后需要重新核对。 |
| 扫码配对 | [电脑授权页](../packages/workbench/src/settings/Companion.tsx) → [配对协议](../packages/companion-protocol/src/pairing.ts) → [原生伴侣](../packages/mobile/src/main.tsx) | 双方独立计算指纹，在电脑批准项目和权限后签发授权。 |
| 从手机发回意见 | [手机控制器](../packages/companion-client/src/index.ts) → [密文中继](../packages/pica-relay/src/server.ts) → [电脑端业务校验](../packages/engine-adapter/src/companion-business.ts) | 中继只负责投递。电脑在执行前核对设备、项目、分支和证据。 |

## 构建与发布

- [引擎来源与同步](../vendor/t3-engine/UPSTREAM_SYNC.md)
- [Mac 安装盘与签名](../packages/desktop/mac/README.md)
- [Android APK 和 iOS 工程](../packages/mobile/README.md)
- [密文中继部署](guide/zh/self-hosting.md)及[协议说明](../packages/companion-protocol/README.md)
- [官网、下载页与双语指南](../packages/site/README.md)

## 关键文档导航

- **开发宪法（最高规范 · v1.6）**：[CONSTITUTION.md](./CONSTITUTION.md)
- **底层实现机制说明书（v2.1 · AI-Native 极简 + 原生移动 APK 版）**：[MECHANISMS.md](./MECHANISMS.md)
- [独立运行本机引擎](./HEADLESS.md)
- [产品提案工具与外部分享接口](./PRODUCT-MCP.md)
- **引擎实机验收**：[启动、跨模型协作、桥接与工作区恢复](./ENGINE-ACCEPTANCE.md)
- [公开发布前的隐私检查](./RELEASE-AUDIT.md)
- **已对齐宪法的冷白瑞士极简全套概念图（v3 · 11 张）**：[design/concepts-v3/index.html](./design/concepts-v3/index.html)
- **评审与历史演进档案（仅供溯源，冲突时一律以开发宪法与底层机制说明书为准）**：
  - [REDTEAM-REVIEW-001.md](./REDTEAM-REVIEW-001.md)（纯工程可实现性红队评审全记录）
  - [RFC-001-PICA-ARCHITECTURE.md](./RFC-001-PICA-ARCHITECTURE.md)
  - [RFC-002-PRODUCT-WORKBENCH.md](./RFC-002-PRODUCT-WORKBENCH.md)
