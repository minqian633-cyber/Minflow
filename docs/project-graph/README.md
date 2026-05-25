# Project Graph Memory

这个目录用于长期保存经过人工确认的 Minflow 项目图谱文档。

当前阶段还没有正式接入 Graphify，也不在这里保存 Graphify 原始输出。Graphify 原始输出默认视为生成物，不直接提交。

未来可以从 Graphify 输出中提炼并人工确认以下长期文档：

- `feature-map.md`
- `agent-routing-map.md`
- `api-settings-map.md`
- `canvas-image-map.md`
- `ai-runtime-map.md`

项目图谱文档只作为辅助理解材料，不替代当前源码、测试、`AGENTS.md` 和 Min 当前任务要求。

当图谱不可用、缺失、过期或生成失败时，必须 graceful fallback 到 `rg`、源码阅读、项目文档和测试脚本，不能因此阻断任务。

## Graphify local status

- Graphify CLI 已安装。
- 当前 `graphify` 命令不在 PATH，但可通过 `uvx --from graphifyy graphify` 临时运行。
- Codex 项目级 Graphify Skill 已安装。
- Graphify 自动 hooks 暂不启用。
- 当前只尝试过 `docs/project-graph` 小范围 smoke test；因当前环境未配置可用 LLM backend，未完成图谱生成。
- Graphify 原始输出不提交。
- 全项目扫描仍需下一阶段确认排除规则后再做。
