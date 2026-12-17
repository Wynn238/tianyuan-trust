# 田源可信智能体平台（Agent Platform）搭建说明

> 对照《管理信息系统》期末大作业说明第 4 部分「智能体系统搭建与原型开发」编写。
> 本文档回答四件事：什么是智能体平台、当前系统为什么一度不算、改了什么、如何验证。

---

## 1. 智能体平台的核心定义、关键能力与评判标准

### 1.1 核心定义：Workflow 与 Agent 的区别

Anthropic 在《Building effective AI agents》中给出了清晰的架构区分（[来源](https://www.anthropic.com/research/building-effective-agents)）：

- **Workflow（工作流）**：大模型和工具由**预定义代码路径**编排；
- **Agent（智能体）**：由大模型**动态决定自己的流程与工具调用**，并对任务完成方式保持控制；
- 两者统称 agentic systems；构建块是 **LLM + Tools + Memory（含检索上下文）**；工程重点包括清晰的工具文档（ACI）、透明展示规划步骤、可靠的评测与护栏。

OpenAI 的智能体构建指南把智能体的核心组件归纳为 **Model（模型）/ Tools（工具）/ Instructions（指令）**，并强调编排模式（单智能体或管理器-子智能体）、护栏、人工介入和执行循环（[Defining agents 文档](https://developers.openai.com/zh-Hans/api/docs/guides/agents/define-agents)）。

### 1.2 智能体平台（与单个智能体应用的区别）

智能体平台不仅提供一个能对话的机器人，而是为智能体的**创建、编排、运行、评测、发布和运营**提供基础设施。以腾讯云智能体开发平台的产品说明为例（[来源](https://cloud.tencent.com/document/product/1759/104193)）：

- 支持标准模式、多智能体模式（Multi-Agent）、单工作流模式等应用形态；
- 覆盖配置、开发、调试、评测、发布、运营的**全生命周期**；
- 提供 RAG / 知识库、连接器与工具、多模型接入、模型/提示词/工作流版本评测、运行日志与用量观测、权限与审计、API/SDK 发布渠道；
- 回答附带命中文档片段、相似度与检索路径，支持人工运营分析。

工信部人工智能标准化技术委员会（MIIT/TC1）的智能体评测系列标准以及中国信通院《智能体技术要求与评估方法》系列规范，覆盖智能体基础技术能力、开发平台、服务应用、多智能体协同、代理型系统、数据分析等方向，并对平台提出自定义模板、开发方式、能力扩展、工作流编排、组件管理、记忆、规划、工具调用、安全与运营管理等要求（[MIIT/TC1 标准宣介](https://aihub.caict.ac.cn/docs/fzc7s3Ai3LmU)）。

### 1.3 归纳后的评判标准

| # | 评判维度 | 合格线 |
|---|---|---|
| 1 | 智能体/模型抽象 | 智能体可被声明式定义：名称、角色、指令、模型、可用工具、最大步数；不是散落在 if/else 里 |
| 2 | 规划—行动—观察循环 | 模型能决定下一步调用哪个工具，读取工具结果（observation）后继续决策，设最大步数/停止条件 |
| 3 | 工具注册表 | 工具有名称、描述、JSON Schema 参数、读写属性、权限边界；调用结果结构化可回填上下文 |
| 4 | 知识与记忆 | 支持知识库/检索，并区分短期会话记忆（多轮上下文）与长期数据上下文 |
| 5 | 多智能体编排 | 有编排者与专业子智能体；可通过委派/路由拆分任务并汇总结果 |
| 6 | 护栏与人工介入 | 输入/输出护栏、能力边界、工具权限、写操作人工确认、错误回退、审计留痕 |
| 7 | 评测与可观测性 | 有评测数据集与通过率指标；运行轨迹、工具调用、耗时、Token 用量、动作状态可查询 |
| 8 | 平台生命周期 | 支持配置/调试/运行/评测/API 接入/版本管理；有开发者与运营视角 |

**判断口诀**：只有“问答 + 固定模板”的是 FAQ；由代码固定路径调用工具的是 Workflow 应用；**模型能自主决定规划和工具调用，并具备平台化的配置、评测、记忆、权限与运维能力，才符合智能体平台定位**。

---

## 2. 对照修改前的现状：哪里不符合

修改前（提交 `8e071f7` 状态）：

| 维度 | 修改前的情况 | 为什么不符合 |
|---|---|---|
| 智能体抽象 | `lib/agent.js` 里按意图 `if` 分支；前端文案写“编排智能体 + 六个角色”，后端其实没有角色定义 | 所谓“角色”是展示文案，没有可配置的 agent registry |
| 规划与工具循环 | `detectIntent()` 正则分类 → 固定代码选工具 → `askLocal` 模板回答；大模型只在 `askLLM()` 最后把已算好的本地草稿改写一遍 | 这是 **workflow**，不是 Anthropic 定义的 model-driven agent；模型看不到工具列表，也不能决定调用工具 |
| 工具调用 | 工具只是模块内部函数（`toolTrace` 等），没有 schema、权限、写操作概念 | 无法由模型/第三方扩展或动态选择 |
| 记忆 | `ask(db,{question,code})` 不接收历史；前端只是视觉上保留 8 条消息；批次号靠客户端 `state.lastCode` | 没有服务端会话记忆，刷新/换设备就丢，无法支持多轮任务 |
| 多智能体 | 没有子智能体、委派、汇总；`content`/`service` 各自是独立端点 | 只有三个并列能力，不是编排-子智能体协作 |
| 动作闭环 | 客服接口返回“已转人工/已打开理赔”等文案，但没有真正创建工单/记录动作，没有确认 | 属于“说要做”，不是“做了并留痕”；无人工审批 |
| 护栏 | 只有关键词 `BOUNDARY` 正则；大模型输出不校验引用/禁用词 | 模型幻觉可能直接展示给消费者 |
| 评测与观测 | 没有评测集、没有运行记录、没有工具调用轨迹留痕、没有延迟/Token 观测 | 无法证明系统有效，也无法持续改进 |
| 文档 | README 写“未配置大模型时使用本地规则引擎”；没有独立《智能体搭建说明》 | 作业要求的“智能体搭建说明文档”缺失 |

**结论**：修改前系统是一个可运行的“溯源/助农业务原型 + 带智能体风格的规则问答工作台”，完成了作业要求中的前端界面、后台数据、部分 AI 和前后端联动；但**不具备智能体平台的平台层能力**，严格按 Anthropic / OpenAI / 信通院等标准评估，应定位为 **Workflow 应用**，而不是 Agent Platform。

---

## 3. 修改后的智能体平台方案

### 3.1 架构总览

```text
platform/
  config/
    agents.json          智能体注册表：指令、工具白名单、最大步数
    eval-cases.json      内置评测集（9 条）
  lib/
    agent-platform.js    平台运行时（Agent Loop / 工具 / 记忆 / 动作 / 评测）
    agent.js             业务工具实现（溯源/检测/冷链/知识库/文案/客服）
  public/
    agent.html           工作台 + 平台控制面（智能体/工具/最近评测）
    js/agent.js          会话 ID、模式徽标、动作确认、评测按钮
  server.js              /api/agent/* 平台 API
  data/                  SQLite（新增 agentSessions/agentRuns/agentActions/agentEvals 表）
```

### 3.2 运行时两种模式（诚实标注）

| 模式 | 触发条件 | 行为 | 前端标识 |
|---|---|---|---|
| **Agent 模式** | 运营后台启用大模型并配置 API Key | 模型获得 `tools` 定义，自主输出 tool_calls；运行时执行工具、把结果回填对话，循环直到最终回答；支持 `delegate` 委派子智能体 | `Agent 模式` |
| **工作流模式** | 未配置大模型或大模型调用失败 | 本地确定性引擎：正则意图 → 固定工具链 → 模板回答；步骤中标注 `orchestrator` 与专业角色 | `工作流模式（确定性兜底）` |

> 这是本次修改的关键诚实点：**没有大模型时不能把它包装成“自主智能体”**。本地模式保证课程演示不依赖 API Key 也能完整跑通；配置 DeepSeek / OpenAI 兼容接口后，`/api/agent/ask` 自动切换到真正的 Agent Loop（工具调用失败自动回退并在步骤里显示 warn）。

### 3.3 智能体注册表（`config/agents.json`）

6 个智能体，其中 1 个编排者 + 5 个专业子智能体：

| ID | 名称 | 角色 | 工具白名单 |
|---|---|---|---|
| orchestrator | 编排智能体 | 分派 | delegate + 只读查询工具；不含写操作 |
| trace | 溯源智能体 | 溯源 | trace_query、pesticide_check、trust_assess、kb_search |
| quality | 质检智能体 | 检测 | test_report、chain_verify、alert_scan、kb_search |
| cold | 冷链智能体 | 冷链 | cold_trace、order_lookup、kb_search |
| content | 内容智能体 | 内容 | content_generate、product_search、kb_search |
| service | 客服智能体 | 客服 | kb_search、order_lookup、price_compose、product_search、ticket_create |

每个智能体配置 `instructions`（系统提示词）、`tools`（白名单）、`maxSteps`。编排者 `maxSteps=6`，子智能体 3–5 步。`platform/AGENT_PLATFORM.md` 与配置文件即“智能体搭建说明”的可审计来源。

### 3.4 工具注册表（14 个）

工具集中在 `lib/agent-platform.js` 的 `TOOLS` 对象，每个工具包含 `label`、`description`、JSON Schema `parameters`、`readOnly` 与 handler：

| 工具 | 类型 | 说明 |
|---|---|---|
| trace_query | 只读 | 批次产地、生产者、记录概况 |
| pesticide_check | 只读 | 用药记录与安全间隔期核算 |
| trust_assess | 只读 | 可信度分档、自动采集率、背书清单 |
| test_report | 只读 | 检测报告与限量对比 |
| chain_verify | 只读 | SHA-256 哈希链重算校验 |
| alert_scan | 只读 | 在办质量/冷链预警 |
| cold_trace | 只读 | 运单与冷链节点温度 |
| order_lookup | 只读 | 订单状态（消费者只能查自己的订单；需登录） |
| price_compose | 只读 | 价格构成 |
| product_search | 只读 | 按预算检索商品 |
| kb_search | 只读 | 平台规则库关键词检索 |
| content_generate | 只读 | 按商品/批次/渠道生成文案 |
| **ticket_create** | **写操作** | 生成待确认的客服工单；确认后才真正调用 `database.createTicket` |
| delegate | 编排 | 编排者调用，委派给 trace/quality/cold/content/service |

### 3.5 运行时闭环

1. `POST /api/agent/ask` → `agentPlatform.runTask()`
2. 读取/创建会话 `agentSessions`，带出最近 8 轮 `history` 和批次记忆 `session.code`
3. Agent 模式：`messages = [system(agent.instructions + 平台规范), history..., user]`，携带 OpenAI 兼容的 `tools` 定义
4. 模型返回 `tool_calls` → `executeTool()` 校验白名单与参数 → 执行工具
5. 工具结果压缩为 JSON 回填 `role: tool` 消息 → 模型继续决策，最多 `maxSteps` 步
6. `delegate` 让父智能体把任务交给子智能体（子智能体有自己的 instructions/工具白名单，返回答案与引用，步骤带 `agent` 字段）
7. 得到最终回答 → `checkGuardrails()`（禁用表述、长度、事实类需引用）；不通过则回退本地工作流并标注 warn
8. 写操作 `ticket_create` 只生成 `agentActions` 的 `pending` 记录；前端显示「确认提交工单 / 取消」，`POST /api/agent/actions/:id/confirm` 才真正写客服工单（并写 `audit_log`）
9. 运行记录写入 `agentRuns`（步骤、工具、引用、护栏、耗时、Token、动作状态），会话追加消息并保存到 SQLite

### 3.6 记忆设计

- 短期会话记忆：`agentSessions.messages` 保留最近 40 条 user/assistant 消息；Agent 模式把最近 `maxHistoryTurns`（8 轮）作为上下文传入。
- 批次记忆：`agentSessions.code` 保存最近批次码；第二轮只问“那检测报告呢”无需再填批次。
- 长期业务数据：工具实时读取 SQLite（批次、农事、检测、链账本、冷链、订单、知识库）；不把业务数据塞进提示词里冒充记忆。
- 本地模式多轮测试：先问“这批货在哪里产的”（带 code），再问“那检测报告里农残合格吗”（只带 sessionId）→ 系统沿用上轮批次并返回检测结论。
- 会话隔离：`getSession()` 只复用本人会话或尚未绑定用户的匿名会话；带着别人的 `sessionId` 不会接管其会话（会新建本会话）。`/api/agent/sessions` 只列本人会话（管理员可列全部）。

### 3.7 平台 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/agent/platform` | 返回 platform/runtime/agents/tools/guardrails/stats/lastEvaluation |
| POST | `/api/agent/ask` | 运行智能体任务；body：`{question, code?, sessionId?}`；返回 `mode/engine/steps/citations/actions/sessionId/runId/guardrails/toolsUsed` |
| GET | `/api/agent/sessions` | 登录用户查看自己的会话（管理员看全部） |
| GET | `/api/agent/runs` | 管理员（`settings.llm` 权限）查看运行轨迹与指标 |
| POST | `/api/agent/actions/:id/confirm` | 消费者确认写操作；创建工单并写审计 |
| POST | `/api/agent/actions/:id/reject` | 消费者取消写操作 |
| POST | `/api/agent/evaluate` | 运行内置 9 条评测用例，返回通过率、逐条检查与耗时；结果存 `agentEvals`。**未登录或非系统管理员只评测本地工作流（forceLocal），避免公共接口触发大模型费用；系统管理员（`settings.llm`）评测当前运行时** |
| POST | `/api/agent/content` / `/api/agent/service` | 保持原工作台兼容的确定性内容/客服工具接口 |

### 3.8 平台控制面（前端）

`/agent.html` 新增「智能体平台 · 平台控制面」：

- 右上角标识当前运行时：`Agent 模式` / `工作流模式 · 本地引擎`（来自 `/api/agent/platform`，不再把本地工作流说成大模型）；
- **智能体编排**：列出 6 个智能体的角色、说明、最大步数与工具清单；
- **工具与动作**：列出 14 个工具，区分「只读」与「写操作 · 需确认」；
- **最近评测**：一键「运行评测」，展示 `通过率 9/9` 及逐条意图/引用/边界/动作结果；
- 问答回答卡片：显示 `Agent 模式 / 工作流模式`、模型、步骤数、耗时、工具列表；待确认动作显示按钮，确认/取消走 API 并提示结果。

---

## 4. 提示词与知识库设计

### 4.1 提示词结构

所有提示词在 `config/agents.json` 的 `instructions` 中可审计，运行时 `buildSystemPrompt()` 追加平台统一规范：

- **编排者**：目标分解、优先 delegate 专业子智能体、事实必须工具取证、写操作只由 service 发起、边界拒答、中文回答先结论后依据、工具失败要说明；
- **溯源/质检/冷链/内容/客服子智能体**：各自职责边界、可用工具白名单、不可越权或编造；
- 输出规范：中文短段落、结论先行、引用工具返回的来源、不替代检测/不作医疗承诺、不泄露农户手机号和精确地址。

### 4.2 知识库

`data/seed.js` 的 14 条 KB（KB01–KB14）覆盖溯源码读法、未检出含义、安全间隔期、坏果赔付、冷链温区、佣金结算、地标合规、数据归属、助农核验、退款运费、预售履约、区块链存证边界、智能体能力边界、合作社代操作规范。`kb_search` 工具按关键词命中，返回引用 `{label: title, source: id}`；LLM 只有在工具返回后才允许引用 KB 内容。后续可替换为向量检索，但当前 JSON/SQLite 演示版不引入向量库依赖。

### 4.3 两个典型工作流

- **消费者溯源问答（Agent 模式）**：模型先调用 `pesticide_check`/`test_report`/`chain_verify` → observation → 综合回答 → 引用；若问到“在哪里产的”则模型可 `delegate` 给 trace 子智能体并在步骤中显示 `trace` 执行链。
- **转人工/投诉（人工干预）**：`ticket_create` 不是直接执行，而是生成 `pending` 动作 → 前端展示「确认提交工单」→ 消费者确认后调用 `createTicket()` 写入 `support_ticket`，再写审计日志；取消/未确认则不会产生工单。

---

## 5. 修改前后逐项对照

| 评判维度 | 修改前 | 修改后 |
|---|---|---|
| 智能体定义 | 硬编码 if 分支 + UI 文案写“角色” | `config/agents.json` 6 个可配置智能体（instructions/tools/maxSteps） |
| 模型决策/工具循环 | 模型仅在最后改写本地草稿 | Agent 模式：OpenAI 兼容 tools + tool_calls + observations 循环，最多 6 步 |
| 工具 | 内部函数，无 schema/权限 | 14 个注册工具，JSON Schema、白名单、只读/写操作区分 |
| 记忆 | 前端视觉保留；后端无 session | `agentSessions` 持久化会话，批次记忆 + 最近 8 轮上下文 |
| 多智能体 | 三个并列端点 | orchestrator + 5 个专业子智能体；`delegate` 委派，子步骤带 `agent` |
| 动作闭环 | 文案“已转人工”但无工单 | `ticket_create` → `pending` → 用户确认 → 真正创建 `support_ticket` + 审计 |
| 护栏 | 关键词正则，模型输出不校验 | 禁用表述/长度/事实引用检查；不通过自动回退本地工作流 |
| 评测 | 无 | 9 条内置评测集 + `POST /api/agent/evaluate` + 通过率/意图/引用/动作/耗时 |
| 观测 | 无运行记录 | `agentRuns` 存步骤、工具、耗时、Token、护栏、动作；`/api/agent/runs` 管理员可查 |
| 文档 | 无专门文档 | 本文件 + README/SPEC/FUNCTIONS 同步 + 配置即提示词来源 |

---

## 6. 验证结果（2026-12-17 本地实测）

环境：Node.js 24（兼容 package.json 要求 Node 22+），全新种子数据库，`NODE_ENV=production`。

1. **语法检查**：`node --check server.js lib/agent-platform.js lib/agent.js lib/database.js lib/trust.js public/js/agent.js` 全部通过。
2. **平台信息接口**：`GET /api/agent/platform` 返回 6 个智能体、14 个工具、runtime.mode=`workflow`（未配置大模型的诚实标识）。
3. **本地工作流问答**：`POST /api/agent/ask`（`这箱梨打过几次药`, code=TY-2026-0912-DS）返回用药 2 次、间隔期核算与 2 条引用，步骤带 `orchestrator`/`trace`/`quality` 分工。
4. **会话记忆**：先问产地（带 code）→ 返回 sessionId；再问“那检测报告里农残合格吗”（只带 sessionId）→ 仍定位 TY-2026-0912-DS，返回检测报告结论。
5. **写操作审批**：登录消费者账号后问“帮我转人工，我要投诉”→ 返回 `intent=action` 和 1 个 `pending` 动作；调用 `POST /api/agent/actions/:id/confirm` → 工单写入 `support_ticket`（通过 `/api/support/tickets` 可查），动作状态变为 `done`；未确认不落库。
6. **内置评测**：`POST /api/agent/evaluate`（或 `cd platform && npm run evaluate:agent`）→ **9/9 通过，通过率 100%**（E1–E9 覆盖用药、检测、冷链、预警、边界拒答、槽位追问、存证、内容、待确认动作）。
7. **Agent Loop 模拟测试**（用模拟 OpenAI 兼容响应，不消耗真实 Token）：
   - 模型返回 `pesticide_check` tool_call → 工具执行 → 模型综合回答：`mode=agent, engine=llm, toolsUsed=pesticide_check, citations=2, guardrails.ok=true`；
   - 模型返回“可以治愈癌症，绝对无农药” → 护栏命中禁用表述 → 自动回退本地工作流（`mode=workflow, engine=local`），步骤首条为「护栏拦截」；
   - 编排者 `delegate(trace)` → 子智能体调用 `trace_query` → 返回答案 → 编排者汇总：步骤中含 `trace` 与 `orchestrator`，`mode=agent`。
8. **回归风险**：新增 `agentSessions/agentRuns/agentActions/agentEvals` 四张业务表只追加，不影响原有 13 张业务表快照；原有 `/api/agent/content`、`/api/agent/service` 保留兼容。

---

## 7. 与作业要求的对应

| 作业要求 | 对应实现 |
|---|---|
| 前端界面开发 | `agent.html` 三工作台 + 平台控制面（智能体/工具/评测）+ 对话/内容/客服页面 |
| 后台逻辑与数据处理 | `agent-platform.js` + `agent.js` 工具 + SQLite 业务数据 + 会话/运行/动作/评测持久化 |
| AI Agent 功能实现 | Agent 注册表、工具调用循环、记忆、多智能体委派、写操作审批、护栏 |
| 前后端联动闭环 | 前端提交问题/动作 → `/api/agent/ask` 运行 → 步骤/回答/引用/待确认动作返回 → 前端展示/确认 → 工单落库 |
| 至少一个可运行原型 | `node scripts/bootstrap-demo.mjs` 启动后访问 `/agent.html`；不配置大模型也可执行工作流模式与评测 |
| 平台选择 | 自研 Node.js + SQLite + 原生前端智能体平台；参考 Anthropic/OpenAI/腾讯云 ADP/信通院规范，不依赖外部 Coze/Dify 账号；LLM 兼容 DeepSeek / OpenAI 接口 |
| 智能体搭建说明文档 | 本文件（定义/能力/标准、评估差距、提示词、知识库、工作流、测试、不足） |

---

## 8. 已知不足与下一步

- 未配置大模型 API Key 时只能演示确定性工作流；要演示完整 Agent Loop 需在运营后台（系统管理员）配置 OpenAI 兼容接口。
- 知识库目前是 SQLite `kb` 关键词检索，不是向量检索；语义召回、rerank 是下一步。
- 评测集只有 9 条，覆盖意图/引用/边界/动作；缺真实用户多样性和长期会话盲测。
- 写操作只实现客服工单；退款、赔付、价格调整等动作未开放，且都需要接入现有业务权限与审计。
- 多智能体 `delegate` 依赖模型提示词触发，没有独立的消息总线/并行编排；当前为顺序委派。
- 运行记录目前保存在 SQLite `agentRuns`，管理员通过 `/api/agent/runs` 查询；尚无实时 streaming、Token 成本面板与租户隔离。
- 本地工作流里 `content`/`service` 端点仍是确定性流程（符合平台“Workflow 模式”的定位），后续可统一纳入 `agentRuns` 追踪。

---

## 9. 参考

1. Anthropic, *Building effective AI agents*：https://www.anthropic.com/research/building-effective-agents
2. OpenAI, *Defining agents*（智能体定义与核心组件）：https://developers.openai.com/zh-Hans/api/docs/guides/agents/define-agents
3. 腾讯云智能体开发平台，产品概述（标准/Multi-Agent/Workflow、全生命周期、评测、观测）：https://cloud.tencent.com/document/product/1759/104193
4. 工信部人工智能标准化技术委员会 MIIT/TC1，智能体评测系列标准宣介：https://aihub.caict.ac.cn/docs/fzc7s3Ai3LmU
5. 中国信息通信研究院《智能体技术要求与评估方法》系列技术规范（覆盖基础设施、数据资源、核心组件、平台支撑、关键能力、典型应用、运营管理；检索来源：公开报道）
6. 本项目《管理信息系统》期末大作业说明（2026-11）。
