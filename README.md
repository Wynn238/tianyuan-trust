# 田源可信 · 农业智能体平台

一个聚焦「智能体系统」的课程原型：**6 个配置化智能体、14 个工具、Agent Loop 工具调用、会话记忆、待确认动作、护栏、评测与运行记录**。

农业溯源（批次、农事、检测、冷链、订单、规则库）只作为智能体可调用的**业务数据与演示场景**。原来围绕电商展开的商城、购物车、结算、农户工作台、运营后台、权限与分账等页面和路由已经删除。

> 详细搭建说明、评判标准、提示词与不足分析见 [platform/AGENT_PLATFORM.md](platform/AGENT_PLATFORM.md)。

## 快速开始

需要 **Node.js 22+**。平台零运行时依赖，**不需要 `npm install`**，也不需要配置账号或大模型 Key。

```bash
git clone https://github.com/Wynn238/tianyuan-trust.git
cd tianyuan-trust
node scripts/bootstrap-demo.mjs
```

首次启动会以 `platform/data/dataset.json` 初始化演示数据并生成 `platform/data/platform.json`，并打开 <http://127.0.0.1:8848/agent.html>。

手动启动：

```bash
cd platform
node server.js
```

Windows 也可以双击根目录的 `启动平台.bat`。

## 平台能力

| 能力 | 现状 |
|---|---|
| 智能体注册表 | `platform/config/agents.json`：编排（orchestrator）+ 溯源/质检/冷链/内容/客服共 6 个；每个有 instructions、工具白名单、最大步数 |
| 独立智能体入口 | 工作台顶部把 6 个智能体分开列示，选中某个专业智能体后与它直接对话；每个智能体有独立会话记忆，本地模式只在自己的职责范围内回答，超出职责会建议切换；也可选择编排智能体自动分派 |
| 工具注册表 | `platform/lib/agent-platform.js`：14 个工具（12 只读查询、`ticket_create` 写操作、`delegate` 委派），带 JSON Schema 与只读/写属性 |
| Agent 模式 | 配置大模型后，`POST /api/agent/ask` 走 OpenAI 兼容 `tools/tool_calls`：模型决定调用哪个工具 → 观察结果 → 继续决策 → 最终回答，最多 6 步 |
| 工作流模式 | 未配置大模型（或调用失败）时回退本地确定性工作流，界面和响应中如实标注 `mode=workflow`；不会把规则路由冒充成模型自主 Agent |
| 多智能体 | 编排者调用 `delegate` 把任务交给 trace / quality / cold / content / service 子智能体；子智能体只能使用自己的工具白名单 |
| 会话记忆 | `agentSessions` 保存最近 8 轮上下文与批次码；浏览器用 `sessionId` 恢复；追问「那检测呢」不需要重复给批次 |
| 人工确认动作 | 写操作 `ticket_create` 只生成 `pending` 动作；用户在工作台点击「确认提交工单」后才创建工单并留痕，取消不落库；确认时必须带创建该动作的 `sessionId` |
| 护栏 | 大模型输出检查禁用功效/绝对化表述、长度、事实类引用要求；不通过自动回退本地工作流并在步骤里标 warn |
| 评测 | 内置 9 条评测用例；工作台「评测与运行」可一键跑；返回通过率、逐条检查、平均耗时 |
| 运行观测 | `agentRuns` 保存每次运行的步骤、工具、引用、护栏、耗时、Token 与动作；`GET /api/agent/runs` 可查最近记录 |

## 页面

入口 `/agent.html`（`/` 自动跳转）是一个独立的平台工作台，有四个视图：

- **智能体工作台**：顶部 6 个智能体标签分开列示、可切换独立入口；输入任务 → 查看回答、引用、执行链路、工具与待确认动作。也可以从「智能体与工具」的卡片点「与它对话」。
- **智能体与工具**：查看 6 个智能体、14 个工具、提示词角色与读写属性。
- **评测与运行**：运行 9 条内置评测，查看逐条结果和最近运行记录。
- **知识库**：14 条平台规则与口径，供 `kb_search` 工具引用。

## 配置大模型（可选）

配置 OpenAI 兼容接口后自动进入 Agent 模式：

```powershell
# Windows PowerShell
$env:LLM_ENABLED = "true"
$env:LLM_BASE_URL = "https://api.deepseek.com/v1"
$env:LLM_MODEL = "deepseek-chat"
$env:LLM_API_KEY = "你的 Key"
node scripts/bootstrap-demo.mjs
```

```bash
# macOS / Linux
LLM_ENABLED=true LLM_BASE_URL='https://api.deepseek.com/v1' LLM_MODEL='deepseek-chat' LLM_API_KEY='你的 Key' node scripts/bootstrap-demo.mjs
```

- 不设置 `LLM_API_KEY` 时不会启用大模型；`LLM_API_KEY` 只注入内存，不写入 `platform.json`。
- 大模型调用失败自动回退本地工作流并在步骤中显示 warn。
- 运行评测默认只验证本地工作流；需要验证真实模型工具循环时，可向 `POST /api/agent/evaluate` 显式传 `{"useLLM":true}`（会消耗 Token）。

## 测试与评测

```bash
cd platform
npm test                 # 冒烟测试：注册表、问答、记忆、审批、评测、旧路由已移除
npm run evaluate:agent   # 直接对当前状态数据库跑 9 条内置评测
```

## 项目结构

```text
platform/
  server.js                  精简 HTTP 服务：仅智能体平台 API 与静态工作台
  lib/agent-platform.js      运行时：智能体注册表、14 个工具、Agent Loop、会话、动作、护栏、评测
  lib/agent.js               农业业务工具实现（溯源/检测/冷链/规则库/文案/客服）
  lib/store.js               轻量 JSON 持久化（会话、运行、动作、评测、演示数据）
  lib/chain.js, trust.js     哈希链校验 / 可信度评分（供工具调用）
  config/agents.json         6 个智能体的 instructions、工具白名单、最大步数
  config/eval-cases.json     9 条内置评测用例
  data/dataset.json               农业演示数据（工具查询的数据源）
  data/platform.json         运行时状态（首次启动生成，不提交）
  public/agent.html          聚焦后的智能体平台工作台
  public/js/agent.js         前端逻辑
  public/assets/platform.css 工作台样式
  scripts/smoke-test.mjs     进程内冒烟测试
  scripts/evaluate-agent.mjs CLI 评测
  AGENT_PLATFORM.md          智能体平台搭建说明
  DEPLOY_ALIYUN.md           可选：阿里云 / Docker 部署
scripts/bootstrap-demo.mjs   一条命令启动
docker-compose.yml, render.yaml, platform/Dockerfile
```

## 平台 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查与当前模式 |
| GET | `/api/agent/platform` | 智能体、工具、护栏、运行时、评测统计 |
| GET | `/api/agent/demo` | 演示批次列表（工作台批次选择） |
| GET | `/api/agent/kb` | 14 条知识库 |
| GET | `/api/agent/runs` | 最近运行记录 |
| POST | `/api/agent/ask` | `{question, code?, sessionId?, agentId?}` → 回答、步骤、引用、动作、会话 ID；`agentId` 默认 `orchestrator`，可选 `trace/quality/cold/content/service` |
| POST | `/api/agent/actions/:id/confirm` | `{sessionId}`；确认并真正创建工单 |
| POST | `/api/agent/actions/:id/reject` | `{sessionId}`；取消动作，不落库 |
| POST | `/api/agent/evaluate` | 运行 9 条内置评测；默认本地工作流，`{useLLM:true}` 需已配置模型 |

## 范围：保留与删除

**保留并强化**：智能体工作台、智能体/工具注册表、工具调用循环、会话记忆、人工确认动作、护栏、评测、运行记录、知识库、农业工具数据。

**删除**（不是「智能体平台」的必需部分，且占据大部分原来页面与代码）：

- 电商：首页商城、商品详情、购物车、结算/订单/支付、收藏、评价、复购、地址、发票、退款。
- 农户工作台：农户入驻、商品/批次管理、农事记录、设备监测、地块地图、结算单、AI 文案入口。
- 运营后台：17 个管理视图、7 类员工角色与权限、审核、工单后台、财务分账、对账、审计、告警处置、地理标志、大模型设置页。
- 展示性内容：品牌片、3D 溯源旅程、物联设备清单、营销页。
- 旧账号体系：消费者/农户/员工账号、验证码、DEMO_PASSWORD、SQLite/Argon2 数据层（改为零依赖 JSON 持久化）。

完整删除/保留依据见 [AGENT_PLATFORM.md](platform/AGENT_PLATFORM.md)。

## 已知边界

- 这是课程演示原型：本地确定性工作流与模拟 OpenAI 兼容响应已验证；**真实大模型 API 调用未在本轮实测**。
- 知识库是关键词检索，不是向量检索；内置评测只有 9 条。
- 写操作目前只实现客服工单；动作确认绑定匿名会话（`sessionId`），适合演示，不是生产级身份认证。
- 多智能体为顺序 `delegate`，没有并行编排；无即时流式输出。
- JSON 状态文件适合单进程演示，不支持多实例并发；部署见 [platform/DEPLOY_ALIYUN.md](platform/DEPLOY_ALIYUN.md)。
