# Pica 开发指令（AGENTS）

本仓库为 **Pica** —— 基于 MIT `t3code` 引擎核（做法 Y 整块引入）打造的开源通用开发 ADE，原生融入「隐形工作流引擎」与项目级「产品」一体两面（活体画布 × 活体产品书），并配套零知识 5G 公网移动伴侣。

## 必读基线文档

动手前务必先读以下三份文档：
1. **[docs/CONSTITUTION.md](./docs/CONSTITUTION.md)**（v1.6 · 最高产品、视觉与工程宪法）
2. **[docs/MECHANISMS.md](./docs/MECHANISMS.md)**（v2.1 · AI-Native 极简底层实现机制，清晰区分硬代码与 Agent 能力）
3. **[docs/design/concepts-v3/index.html](./docs/design/concepts-v3/index.html)**（已锁定的全套 11 张冷白瑞士极简视觉基线）

## 核心开发纪律

1. **目标导向、允许自主择优**：
   - 刚性底线不可突破（80/20 主次与防臃肿、反硬编码 7 条、冷白瑞士极简视觉基线、隐私零泄露、绝不污染 `~/.t3`、公开源码绝不硬编码任何个人域名/IP/本机路径/凭据）；
   - 具体工程实现允许自主切换为更简洁、更稳妥或体验更优的方案，落定后顺手更新 `docs/MECHANISMS.md` 保持一致。
2. **复用优先、拒绝防御性编程**：
   - `t3code` 引擎已有的能力（Provider 驱动、`orchestration-v2` 编排与 MCP、原生 `node:sqlite`、现成权限模式与 `RuntimeRequest` 审批卡、PTY、Git/Worktree/PR、Preview & `PickPreload`、定时任务、Settings、`client-runtime`）直接复用，绝不重造；
   - 柔性理解与协作（存量扫描、代码反推、增量漂移、`Pica Flow` 编排、规则提议）交给 Agent + 内置系统 Skill，不堆砌过度防御的硬代码状态机。
3. **代码语言与开源卫生**：
   - 全部代码注释、文档字符串、TODO 与文档使用简体中文；
   - 严禁在代码、提交、示例、文档或截图中出现任何本机真实用户名路径、个人私域域名/IP 或明文凭据。
