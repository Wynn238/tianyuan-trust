# 田源可信智能体平台 · 搭建说明

> 本文档对应《管理信息系统》期末大作业第 4 部分「智能体系统搭建与原型开发」。
> 重点回答：智能体平台是什么、本项目的最终边界是什么、删除了什么、保留了什么、如何运行与验证。

## 1. 智能体平台的定义与评判标准

### 1.1 Workflow 与 Agent

Anthropic 在 [Building effective AI agents](https://www.anthropic.com/research/building-effective-agents) 中区分了两类 agentic system：

- **Workflow**：大模型和工具通过预定义代码路径编排；
- **Agent**：大模型动态决定自己的流程与工具调用，对如何完成任务保持控制。

构建块是 **LLM + Tools + Memory**；工程上需要清晰工具接口、透明的规划步骤、评测与护栏。OpenAI 的智能体文档把核心组件归纳为 **Model / Tools / Instructions**，并强调编排模式、护栏与人工介入（[Defining agents](https://developers.openai.com/zh-Hans/api/docs/guides/agents/define-agents)）。

### 1.2 智能体平台比单个智能体应用多什么

以 [腾讯云智能体开发平台产品概述](https://cloud.tencent.com/document/product/1759/104193) 为例，平台支持标准、Multi-Agent、Workflow 等多种形态，并覆盖配置、开发、调试、评测、发布、运营全生命周期；提供知识库/检索、工具与连接器、多模型接入、版本评测、运行日志与用量、权限与审计。工信部人工智能标准化技术委员会（MIIT/TC1）的智能体评测系列标准及中国信通院《智能体技术要求与评估方法》系列规范，覆盖智能体基础技术能力、开发平台、服务应用、多智能体协同、运营管理，并关注记忆、规划、工具调用与安全（[MIIT/TC1 标准宣介](https://aihub.caict.ac.cn/docs/fzc7s3Ai3LmU)）。

### 1.3 本项目采用的 8 条判断标准

| # | 维度 | 合格线 |
|---|---|---|
| 1 | 智能体抽象 | 智能体可配置：名称、角色、指令、工具白名单、最大步数 |
| 2 | 规划—工具—观察循环 | 模型自主发起工具调用、读取 observation 后继续决策，有最大步数/停止条件 |
| 3 | 工具注册表 | 工具带描述、JSON Schema、只读/写属性与权限边界 |
| 4 | 知识与记忆 | 知识库检索 + 持久化短期会话上下文 + 批次记忆 |
| 5 | 多智能体编排 | 编排者与专业子智能体，可委派并汇总 |
| 6 | 护栏与人工介入 | 能力边界、输出护栏、写操作待确认、失败回退 |
| 7 | 评测与可观测性 | 评测集与通过率；运行步骤、工具、耗时、Token、动作可查询 |
| 8 | 平台生命周期 | 配置化运行、API/前端接入、部署与状态管理；明确不做什么 |

**判断结论**：只有问答模板或固定工具链的，是 FAQ/Workflow 应用；**模型能自主规划并调用工具，同时平台层具备配置、记忆、护栏、评测与人工确认动作，才符合智能体平台定位**。

## 2. 作业文档的要求与边界选择

作业第 4 部分要求：

1. 前端界面开发：功能选择、信息输入、结果展示页面；
2. 后台逻辑与数据处理：接收输入、处理查询、调用大模型或知识库、生成返回结果；
3. AI Agent 功能实现：结合项目场景设计智能体任务与工作流程，完成至少一个核心功能；
4. 前后端功能联动：前端提交问题/任务 → 后台调用数据或智能体 → 结果返回前端展示，形成闭环；
5. 最终交付：可运行的智能体系统 Demo + 智能体搭建说明文档（平台选择、提示词、知识库或工作流、测试情况及不足）。

作业并没有要求做一个完整农产品电商平台，也没有要求农户端、运营后台或支付/分账。因此本轮把项目从「农业电商大系统里附带智能体」改为「**以农业溯源为工具场景的智能体平台**」：业务数据继续供工具调用，业务外壳全部删除。

## 3. 冗余判定与删减结果

### 3.1 删除：与智能体平台主线无关的业务外壳

| 原功能/内容 | 为什么删 |
|---|---|
| 消费者商城（首页、商城、商品详情、购物车、结算、订单、收藏、评价、复购、退款） | 属于电商交易系统，不是智能体的任务、工具或平台能力；占大量页面与 API，却不决定系统是否算 Agent |
| 农户工作台（入驻、商品、批次、农事记录、设备监测、地块地图、结算单） | 是原业务的数据录入后台；本平台只需要只读工具数据，不需要这些 UI |
| 运营后台 17 个视图（审核、预警处置、财务、对账、权限、角色、审计、地理标志、大模型设置页等） | 人工作业后台，不是智能体平台的开发/评测/运营控制面；保留会稀释主题 |
| 账号与权限：消费者/农户/员工登录、DEMO_PASSWORD、Argon2、SQLite | 与作业要求的智能体能力无关；确认动作改为绑定当前会话 `sessionId`（演示级），不再依赖账号体系 |
| 展示性内容：品牌片、3D 溯源旅程、物联设备清单、营销长页 | 展示成本高但与智能体规划、工具、记忆、评测无关 |
| 旧文档 SPEC.md、FUNCTIONS.md、ACCOUNTS.md、CloudBase 部署等 | 描述旧业务、旧账号，已失效；能力与接口统一收敛到 README + 本文档 |

### 3.2 保留并强化：智能体平台的必要内容

| 保留内容 | 作用 |
|---|---|
| 智能体工作台（输入任务、批次选择、回答、引用、执行链路、动作确认） | 作业要求的前端界面与前后端联动闭环 |
| 6 个智能体定义 `config/agents.json` | 平台 Agent registry；instructions 即提示词 |
| 14 个工具与 Agent Loop | 模型自主决策与工具执行；本地工作流兜底 |
| 会话持久化 `agentSessions` | 多轮上下文与批次记忆 |
| 待确认动作 `agentActions` → `supportTickets` + `agentAudit` | 写操作人工介入的完整闭环 |
| 9 条内置评测 `eval-cases.json` + 结果 | 测试与持续改进的最小闭环 |
| 运行记录 `agentRuns` | 可观测性：步骤、工具、耗时、Token、护栏 |
| 14 条农业规则知识库 | 知识库设计与引用来源 |
| 农业演示数据 `data/dataset.json` | 让工具（批次、检测、冷链、订单、规则）有真实感的可查数据 |

### 3.3 技术栈也做了减法

- 从 Node.js + SQLite + Argon2 + 原生多页应用，改为 **Node.js 原生 HTTP + JSON 文件（`platform/data/platform.json`） + 单页工作台**；
- `package.json` 零运行时依赖，无需 `npm install`；启动只需 `node server.js` 或 `node scripts/bootstrap-demo.mjs`；
- `server.js` 只保留平台 API 与工作台静态文件；旧电商/农户/后台 URL 返回 404（`/` 跳转 `/agent.html`）；
- 旧 `lib/auth.js`、`commerce.js`、`database.js`、`devices.js`、`qr.js`、`secrets.js` 已删除；`store.js` 提供 150 行左右的轻量持久化。

## 4. 最终架构

```text
platform/
  server.js                 精简 HTTP：/api/health、/api/agent/*、工作台静态文件
  lib/agent-platform.js     智能体注册表、工具表、Agent Loop、记忆、审批、护栏、评测
  lib/agent.js              业务工具实现（溯源/检测/冷链/知识库/文案/客服）
  lib/store.js              JSON 状态：会话、运行、动作、评测、工单、审计
  lib/chain.js              哈希链校验（供质检工具）
  lib/trust.js              可信度评分（供溯源工具）
  config/agents.json        6 个智能体的 instructions、tools、maxSteps
  config/eval-cases.json    9 条评测用例
  data/dataset.json              农业演示数据（工具数据源）
  data/platform.json        首次启动自动生成（.gitignore，不提交）
  public/agent.html         智能体平台工作台（四视图 SPA）
  public/js/agent.js        前端逻辑
  public/assets/platform.css 样式
  scripts/smoke-test.mjs    npm test 进程内冒烟测试
  scripts/evaluate-agent.mjs npm run evaluate:agent
```

### 4.1 运行时两种模式

| 模式 | 触发 | 行为 | 标识 |
|---|---|---|---|
| **Agent 模式** | 设置 `LLM_ENABLED=true`、`LLM_API_KEY` 及兼容 Base URL | 模型收到 tools 定义，自主返回 `tool_calls`；运行时执行工具、回填 observation、继续循环，最多 6 步；可 `delegate` 子智能体 | `mode=agent`、界面「Agent 模式」 |
| **工作流模式** | 未配置大模型、显式关闭或模型调用失败 | 正则意图 → 固定工具链 → 模板回答；有步骤与引用 | `mode=workflow`、界面「工作流模式」 |

> **诚实边界**：没有大模型时它只是本地工作流，不宣称自主智能体。要验证真正的 Agent Loop，需要配置真实 OpenAI 兼容接口；本轮验证的是模拟 OpenAI 兼容响应。

### 4.2 智能体注册表（`config/agents.json`）

| ID | 名称 | 角色 | 工具白名单 |
|---|---|---|---|
| orchestrator | 编排智能体 | 分派 | `delegate` + 只读查询工具（不含写操作） |
| trace | 溯源智能体 | 溯源 | trace_query、pesticide_check、trust_assess、kb_search |
| quality | 质检智能体 | 检测 | test_report、chain_verify、alert_scan、kb_search |
| cold | 冷链智能体 | 冷链 | cold_trace、order_lookup、kb_search |
| content | 内容智能体 | 内容 | content_generate、product_search、kb_search |
| service | 客服智能体 | 客服 | kb_search、order_lookup、price_compose、product_search、ticket_create |

每个智能体的系统提示词在 `instructions` 字段，运行时会追加平台统一规范（事实必须工具取证、不编造、写操作需确认、功效类拒答、中文先结论后依据）。

**独立入口**：工作台顶部把 6 个智能体分开列示为标签，点击某个专业智能体即直接与它对话（`agentId=trace/quality/cold/content/service`）；每个智能体使用独立的本地会话键与 `sessionId`。Agent 模式下，所选子智能体收到自己的 instructions 与工具白名单并自主调用；本地工作流模式下，专业智能体只接受自己职责范围的问题，越界时返回「能力边界」并建议切换到对应智能体。选择「编排智能体」时仍由编排者自动分派或 `delegate`。

### 4.3 工具注册表（14 个）

| 工具 | 属性 | 用途 |
|---|---|---|
| trace_query | 只读 | 批次、产地、生产者、记录概况 |
| pesticide_check | 只读 | 用药记录、安全间隔期 |
| trust_assess | 只读 | 可信度分档、自动采集率、背书清单 |
| test_report | 只读 | 检测报告与限量对比 |
| chain_verify | 只读 | 哈希链重算校验 |
| alert_scan | 只读 | 待处置质量/冷链预警 |
| cold_trace | 只读 | 运单与冷链温度节点 |
| order_lookup | 只读 | 演示订单状态查询 |
| price_compose | 只读 | 商品价格构成 |
| product_search | 只读 | 按预算检索商品 |
| kb_search | 只读 | 14 条平台规则库检索 |
| content_generate | 只读 | 按商品/批次/渠道生成文案素材 |
| **ticket_create** | **写操作（需确认）** | 生成 pending 客服工单 |
| **delegate** | **委派** | 编排者把任务交给专业子智能体 |

### 4.4 Agent Loop 与多智能体

1. `POST /api/agent/ask`（可带 `agentId`；默认 `orchestrator`）→ `runTask()`
2. 读取/创建 `agentSessions`，带出最近 8 轮 history 和批次记忆 `session.code`
3. Agent 模式拼装 `system(instructions + 规范) + history + user + tools`，调用 OpenAI 兼容 `/chat/completions`
4. 模型返回 `tool_calls` → `executeTool()` 检查工具白名单 → 执行 → 观察结果写回 `role: tool` → 继续循环
5. `delegate` 调用子智能体：子智能体有独立的 instructions、工具白名单与 maxSteps；步骤带 `agent` 字段
6. 最终回答 → `checkGuardrails()`（禁用表述、长度、事实类引用）；不通过回退本地工作流并标注 warn
7. 运行记录入 `agentRuns`，会话入 `agentSessions`，持久化到 JSON

### 4.5 记忆

- 会话：`agentSessions` 保存最近 40 条消息，Agent 模式送最近 8 轮上下文。
- 批次：`session.code` 保存最近批次；第二轮只带 `sessionId` 也能沿用。
- 隔离：`sessionId` 是浏览器本地存储的随机会话标识；请求只能复用同一 `sessionId` 的会话，未匹配则新开会话；动作确认也要求匹配动作的 `sessionId`。这是演示级鉴权，不是账号体系。

### 4.6 人工确认动作

- 用户说「帮我转人工，我要投诉」/「提交工单」 → 本地工作流或 Agent 调用 `ticket_create`。
- 工具只创建 `pending` 动作（`agentActions`），不写工单；回答附带待确认提示。
- 前端显示「确认提交工单 / 取消」。
- 确认：`POST /api/agent/actions/:id/confirm` 携带 `{sessionId}`；会话匹配才执行：写入 `supportTickets`（`open`）并追加 `agentAudit`，动作变 `done`。
- 取消：`/reject` → 动作变 `rejected`，不创建工单。错误会话返回 403。

### 4.7 评测

- 9 条内置用例：用药、检测、冷链、预警、功效边界拒答、槽位缺失追问、链上核验、内容生成、待确认写操作。
- `POST /api/agent/evaluate` 默认只跑本地工作流（`forceLocal=true`），避免公共页面误触大模型费用；请求 `{useLLM:true}` 且配置了模型时才验证 Agent 运行时。
- 结果写入 `agentEvals`，工作台「评测与运行」显示通过率、逐条通过与失败检查点、平均耗时。
- CLI：`cd platform && npm run evaluate:agent`。

## 5. 前端工作台（`/agent.html`）

- 左侧导航：智能体工作台 / 智能体与工具 / 评测与运行 / 知识库。
- 工作台：顶部「6 个智能体，各自独立入口」标签（编排/溯源/质检/冷链/内容/客服）；批次选择、任务输入、示例任务（随所选智能体过滤）、回答卡片（执行链路可展开、引用、模式、意图、置信度、耗时、工具）、待确认动作按钮、继续追问。每个智能体有独立会话记忆。
- 智能体与工具：6 个智能体分卡片列示（角色/描述/工具白名单/最大步数），每张卡片带「与它对话」按钮；下方为 14 个工具表（只读/写操作/委派）。
- 评测与运行：运行本地评测、逐条结果、最近运行记录（问题、模式、工具、步数、耗时、护栏状态）。
- 知识库：14 篇规则折叠查看。
- 移动端：侧栏抽屉、单列布局。

## 6. 配置与部署

环境变量（仅需要时设置）：

| 变量 | 说明 |
|---|---|
| `LLM_ENABLED` | `true` 启用；`false` 强制本地工作流；不设置但有 `LLM_API_KEY` 时自动启用 |
| `LLM_BASE_URL` | OpenAI 兼容接口，默认 `https://api.deepseek.com/v1` |
| `LLM_MODEL` | 默认 `deepseek-chat` |
| `LLM_API_KEY` | 仅注入内存，不写入状态文件 |
| `LLM_TEMPERATURE` | 默认 0.2 |
| `HOST` / `PORT` | 默认 `127.0.0.1` / `8848` |
| `AGENT_STATE_FILE` | 可指定 JSON 状态文件路径（测试用临时文件） |

部署见 [DEPLOY_ALIYUN.md](DEPLOY_ALIYUN.md)（Docker / 阿里云）与 `docker-compose.yml`、`render.yaml`。

## 7. 验证结果

在精简完成后本地实测：

1. `node --check server.js lib/store.js lib/agent-platform.js lib/agent.js public/js/agent.js scripts/smoke-test.mjs scripts/evaluate-agent.mjs` 通过。
2. `cd platform && npm test`（进程内临时状态文件）：
   - 注册表 6 智能体 / 14 工具 / `workflow` 模式；
   - 14 条知识库、演示批次加载；
   - 「这箱梨打过几次药」→ `intent=pesticide, mode=workflow, citations=3`，步骤含 `orchestrator`、`trace`；
   - 独立入口：`agentId=quality` 直接处理「检测报告里农残合格吗」且步骤归属 quality；`agentId=trace` 问检测问题返回 `intent=scope`、步骤 warn 并建议切换；`agentId=service` 处理转人工并生成 pending 工单；未知 `agentId` 返回 400；
   - 仅带 `sessionId` 追问「那检测报告里农残合格吗」→ 沿用 `TY-2026-0912-DS`；
   - 「帮我转人工，我要投诉」→ `pending` 动作 → 错误 `sessionId` 403 → 正确 `sessionId` 确认 → 工单落库；取消不新增工单；
   - 内置评测 9/9 通过；
   - `/` 302 → `/agent.html`；`/admin.html`、`/api/orders` 已返回 404。
3. `npm run evaluate:agent` → 9/9，通过率 100%（本地工作流，平均约 3 ms）。
4. 模拟 OpenAI 兼容响应（不消耗真实 Token）：
   - 模型返回 `pesticide_check` tool_call → 工具执行 → 最终回答：`mode=agent, engine=llm, toolsUsed=pesticide_check, citations=2, guardrails.ok=true`；
   - 模型输出含禁用功效表述 → 护栏拦截并回退工作流（首条步骤「护栏拦截」）；
   - 编排者 `delegate(trace)` → 子智能体 `trace_query` → 汇总：步骤 agents 含 `trace, orchestrator`，tools 含 `delegate, trace_query`。
5. 无头 Edge 1440×1100 打开 `/agent.html` 截图检查：新工作台正常渲染，首屏完整显示导航、示例任务、输入区与发送按钮（仅桌面截图，未做全量多端视觉回归）。
6. 没有 `.env` 或外部服务依赖时可直接启动；真实大模型 API 未在本轮调用，需配置 `LLM_API_KEY` 后实测。

## 8. 已知不足与下一步

- 真实大模型提供方未实测；仅通过模拟 OpenAI 兼容响应验证了工具循环、护栏回退与多智能体委派。
- 知识库为关键词检索，不是向量检索；9 条评测集规模有限。
- 多智能体为顺序委派，没有并行执行、消息总线与共享黑板。
- 人工确认动作是演示级会话鉴权（`sessionId`），不支持多用户账号、轮班坐席、工单后台；写操作仅客服工单。
- JSON 文件适合单进程演示，不支持多实例并发；无流式输出、Token 成本面板。
- 桌面 1440×1100 已用无头 Edge 截图检查首屏渲染；移动端与其他浏览器未做全量视觉/交互回归。

## 9. 参考

1. Anthropic, *Building effective AI agents*：https://www.anthropic.com/research/building-effective-agents
2. OpenAI, *Defining agents*：https://developers.openai.com/zh-Hans/api/docs/guides/agents/define-agents
3. 腾讯云智能体开发平台，产品概述：https://cloud.tencent.com/document/product/1759/104193
4. 工信部人工智能标准化技术委员会 MIIT/TC1，智能体评测系列标准宣介：https://aihub.caict.ac.cn/docs/fzc7s3Ai3LmU
5. 中国信息通信研究院《智能体技术要求与评估方法》系列技术规范（公开报道）
6. 本项目《管理信息系统》期末大作业说明
