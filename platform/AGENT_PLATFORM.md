# 田源可信 · AI 智能体能力模块搭建说明

> 对应《管理信息系统》期末大作业第 4 部分「智能体系统搭建与原型开发」。
> 本项目的主题是**农产品溯源与助农电商智能服务平台**：连接农户（合作社）与城市消费者，运用物联网溯源数据采集、区块链存证与 AI 智能体（内容生成、智能客服、溯源问答），实现「从田间到餐桌」的可信农产品流通。AI 智能体是平台中的一项能力，不是一个替代农业平台定位的独立「智能体平台」。

## 1. 模块定位

平台采用双边结构：

- **供给端**：农户（合作社）入驻、商品与批次管理、农事记录、设备监测、订单与结算；
- **消费端**：商城、商品详情、购物车、订单、评价、扫码溯源、AI 问答/文案/客服；
- **运营端**：审核、客服工单、预警、链账本、分账对账、角色权限、审计、大模型设置。

本次针对作业第 4 部分重点建设和验证的是其中的 **AI 智能体能力模块**。它由工作台页面、后台运行时和评测/运行记录组成，服务三个明确场景：

1. **溯源问答**：某批次谁种的、打过几次药、检测是否合格、冷链是否超温、存证是否被改过；
2. **内容生成**：基于批次档案生成朋友圈/小红书/详情页文案与短视频脚本；
3. **智能客服**：售后赔付、物流、发票、结算规则，并在需要时转人工。

## 2. 智能体与工作流的评判标准

Anthropic 将 agentic system 区分为：**Workflow**（大模型和工具通过预定义代码路径编排）与 **Agent**（大模型动态决定自己的流程与工具调用）（[Building effective AI agents](https://www.anthropic.com/research/building-effective-agents)）。OpenAI 的智能体文档把核心组件归纳为 **Model / Tools / Instructions**，并强调编排、护栏与人工介入（[Defining agents](https://developers.openai.com/zh-Hans/api/docs/guides/agents/define-agents)）。

工信部人工智能标准化技术委员会（MIIT/TC1）的智能体评测系列标准及中国信通院《智能体技术要求与评估方法》系列规范，覆盖智能体基础技术能力、开发平台、服务应用、多智能体协同、运营管理，并关注规划、记忆、工具调用与安全（[MIIT/TC1 标准宣介](https://aihub.caict.ac.cn/docs/fzc7s3Ai3LmU)）。腾讯云智能体开发平台的产品说明则展示了标准、Multi-Agent、Workflow 多种形态和「配置—开发—调试—评测—发布—运营」全生命周期（[产品概述](https://cloud.tencent.com/document/product/1759/104193)）。

据此，本模块按以下 8 项标准建设：

| # | 维度 | 本模块的对应实现 |
|---|---|---|
| 1 | 智能体抽象 | `config/agents.json` 定义 6 个智能体：instructions、工具白名单、最大步数 |
| 2 | 规划—行动—观察 | Agent 模式：模型返回 `tool_calls` → 执行工具 → 回填结果 → 继续决策；最多 6 步 |
| 3 | 工具注册表 | 14 个工具，带描述、JSON Schema、只读/写属性与智能体白名单 |
| 4 | 知识与记忆 | 14 条知识库（kb_search）+ 会话持久化 + 批次记忆 |
| 5 | 多智能体编排 | 编排智能体通过 `delegate` 分派 trace / quality / cold / content / service |
| 6 | 护栏与人工介入 | 能力边界、输出护栏、工单待确认、失败回退 |
| 7 | 评测与可观测性 | 9 条内置评测，通过率/意图/引用/动作；运行记录含步骤、工具、耗时、Token |
| 8 | 生命周期 | 配置化、API、工作台、运行记录、部署与权限沿用主平台 |

同时必须诚实说明边界：**未配置大模型时运行的是本地确定性工作流，`mode=workflow`，不是模型自主 Agent**。配置大模型后，`/api/agent/ask` 才走模型自主工具调用循环；模型调用失败会自动回退本地工作流并在步骤中显示 warn。

## 3. 模块架构

```text
platform/
  config/agents.json         6 个智能体：instructions、tools、maxSteps
  config/eval-cases.json     9 条内置评测用例
  lib/agent-platform.js      Agent registry / 工具表 / Agent Loop / 会话 / 动作 / 护栏 / 评测
  lib/agent.js               业务工具实现（溯源/检测/冷链/知识库/文案/客服）
  lib/sqlite-compat.js       Node 内置 node:sqlite 的 better-sqlite3 兼容层
  server.js                  /api/agent/* 路由（以及原农业平台其他 API）
  public/agent.html          智能体工作台：溯源问答 / 内容生成 / 智能客服 + 平台控制面
  public/js/agent.js         工作台前端
```

数据库：原平台 SQLite（`platform/data/tianyuan.sqlite`）在 `ARRAY_TABLES` 中新增 `agentSessions`、`agentRuns`、`agentActions`、`agentEvals`；业务数据（批次、农事记录、检测、冷链、订单、知识库）仍来自原平台 SQLite。

> 依赖说明：恢复时本机缺少 C++ 构建工具，better-sqlite3 13.2.0 无法从源码编译。`lib/sqlite-compat.js` 用 Node.js 24 内置的 `node:sqlite` 实现项目用到的 better-sqlite3 子集（exec / pragma / prepare / transaction / close，并支持嵌套事务 savepoint）；`lib/database.js`、口令重置脚本和快照测试改用该兼容层，`package.json` 只保留 `argon2`。运行需要 Node.js 24+。

## 4. 智能体注册表（6 个）

| ID | 名称 | 角色 | 工具白名单 | 最大步数 |
|---|---|---|---|---|
| orchestrator | 编排智能体 | 分派 | `delegate` + 只读查询工具 | 6 |
| trace | 溯源智能体 | 溯源 | trace_query、pesticide_check、trust_assess、kb_search | 4 |
| quality | 质检智能体 | 检测 | test_report、chain_verify、alert_scan、kb_search | 4 |
| cold | 冷链智能体 | 冷链 | cold_trace、order_lookup、kb_search | 3 |
| content | 内容智能体 | 内容 | content_generate、product_search、kb_search | 3 |
| service | 客服智能体 | 客服 | kb_search、order_lookup、price_compose、product_search、ticket_create | 5 |

系统提示词就是 `config/agents.json` 中每个智能体的 `instructions`，运行时会追加平台统一规范（事实必须工具取证、不编造、写操作需用户确认、功效类拒答、中文先结论后依据）。修改配置后重启服务生效。

## 5. 工具注册表（14 个）

| 工具 | 属性 | 用途 |
|---|---|---|
| trace_query | 只读 | 批次、产地、生产者、记录概况 |
| pesticide_check | 只读 | 用药记录、安全间隔期 |
| trust_assess | 只读 | 可信度分档、自动采集率、背书清单 |
| test_report | 只读 | 检测报告与限量对比 |
| chain_verify | 只读 | SHA-256 哈希链重算校验 |
| alert_scan | 只读 | 待处置质量/冷链预警 |
| cold_trace | 只读 | 运单与冷链温度节点 |
| order_lookup | 只读 | 演示订单状态查询（消费者只能查自己的订单） |
| price_compose | 只读 | 商品价格构成 |
| product_search | 只读 | 按预算检索商品 |
| kb_search | 只读 | 14 条平台规则库检索 |
| content_generate | 只读 | 商品/批次/渠道文案素材 |
| **ticket_create** | **写操作 · 需确认** | 生成 pending 客服工单 |
| **delegate** | **委派** | 编排者把任务交给专业子智能体 |

## 6. 运行时闭环

1. `POST /api/agent/ask` → `runTask()`
2. 读取或创建 `agentSessions`，带出最近 8 轮 history 与批次记忆 `session.code`
3. Agent 模式：`system(instructions + 规范) + history + user + tools` 调用 OpenAI 兼容 `/chat/completions`
4. 模型返回 `tool_calls` → 检查工具白名单 → 执行工具 → observation 以 `role: tool` 回填 → 继续循环
5. `delegate` 调用子智能体（独立 instructions / tools / maxSteps），步骤带 `agent` 字段
6. 最终回答 → 护栏检查（禁用表述、长度、事实类引用要求）；不通过回退本地工作流，并写 warn 步骤
7. 写入 `agentRuns`（步骤、工具、引用、护栏、耗时、Token、动作）和 `agentSessions`，保存到 SQLite

### 6.1 记忆

- `agentSessions.messages` 保留最近 40 条消息，Agent 模式传入最近 8 轮上下文；
- `session.code` 保存最近批次；第二轮只问「那检测报告呢」仍沿用批次；
- 只允许复用同一用户或匿名会话的 `sessionId`，不能接管他人的会话；
- 前端 `localStorage` 保存 `sessionId`（`ty_agent_session`），刷新后可继续追问。

### 6.2 人工确认写操作

- 消费者登录后说「帮我转人工，我要投诉」→ 智能体调用 `ticket_create`，只创建 `pending` 动作；
- 前端出现「确认提交工单 / 取消」；确认调用 `POST /api/agent/actions/:id/confirm`，校验当前消费者与会话后才向 `support_ticket` 插入工单并写审计；
- 取消 `/reject` 不创建工单；未登录/非消费者/错误会话会被拒绝。

> 生产边界：这是演示级确认流程，账号是公开演示账号；不应录入真实订单、手机号或个人信息。

### 6.3 评测与观测

- 9 条内置评测：用药与间隔期、检测报告、冷链、质量预警、功效边界拒答、槽位缺失追问、链上核验、内容生成、待确认写操作（E1–E9）。
- `POST /api/agent/evaluate`：未配置/非管理员只评测本地工作流，避免公共接口误触发真实模型费用；系统管理员（`settings.llm` 权限）评测当前运行时。配置后评测会消耗真实 Token。
- 前端「平台控制面」可查看 6 个智能体、14 个工具与最近评测；
- `GET /api/agent/runs`：管理员查看最近运行轨迹；`GET /api/agent/sessions`：登录用户查看自己的会话。

## 7. 工作台前端（`/agent.html`）

角色首页入口：`public/js/role-ai.js` + `public/assets/role-ai.css` 在三个角色首页首屏渲染显眼的深绿色 AI 智能体卡片：

- 消费者首页 `/`：消费者助手，示例问句（用药/检测/冷链），CTA「进入消费者智能体」；
- 农户工作台 `/farmer.html`：农户经营助手（文案/用药/检测），CTA「打开农户经营助手」；
- 员工后台 `/admin.html`：按登录员工 `staffRole` 切换「平台运营助手/审核助手/质检助手/客服助手/财务助手/产地运营助手/系统管理员助手」标题与说明，共用可用的示例问句。

卡片里的示例链接形如 `/agent.html?ask=这箱梨打过几次药&code=TY-2026-0912-DS`；`public/js/agent.js` 的 `maybeAutoAsk()` 读取 `ask`/`code` 查询参数，选中批次、预填并自动提问，因此从角色首页一步进入对应任务。

工作台仍是原农业平台的三大能力页签：

- **溯源问答**：按批次对话，回答显示执行链路、引用来源、置信度；待确认动作有按钮；
- **内容生成**：选商品、批次、渠道，生成标题、卖点、分镜/话术与话题标签；
- **智能客服**：规则解释、订单定位与转人工提示；
- **平台控制面**：智能体编排、工具与动作、最近评测（一键运行本地评测）；
- **知识库**：展示 14 条规则的摘要，可点开查看正文。

> 当前恢复版没有把 6 个智能体拆成独立对话页签：最新那次「聚焦版智能体平台」的代码已通过 revert 撤下并保留在 Git 历史中（提交 `c244fa8`）。如果后续需要独立入口，可在不改变农业平台主体的情况下再移植。

## 8. 恢复后验证结果

2026-12-17 在本机（Node 24.19.0）实测：

1. `npm ci` 因 better-sqlite3 13.2.0 无法从源码编译失败；改用 `node:sqlite` 兼容层并只安装 `argon2` 后服务正常启动（`/api/health` 返回 `{"ok":true,...}`）。
2. `node --test tests/acceptance/phase0.test.mjs`：**6 pass / 0 fail**。覆盖未登录 401、匿名 meta、农户会话与数据范围、消费者订单隔离、七类员工权限矩阵、Origin 校验与设置密钥脱敏。
3. `node tests/acceptance/snapshot.mjs --check`：重建全新种子库后已把基线更新为当前数据（9 农户 / 9 商品 / 12 批次 / 10 订单等）；检查通过。
4. `npm run evaluate:agent`：**9/9，通过率 100%**（本地工作流）。
5. 模拟 OpenAI 兼容响应（不消耗真实 Token）：
   - 模型返回 `pesticide_check` tool_call → 工具执行 → 最终回答：`mode=agent, engine=llm, toolsUsed=pesticide_check, citations=2, guardrails.ok=true`；
   - 模型输出含禁用功效表述 → 护栏拦截并回退工作流（首条步骤「护栏拦截」）；
   - 编排者 `delegate(trace)` → 子智能体 `trace_query` → 汇总：步骤 agents 含 `trace, orchestrator`，tools 含 `delegate, trace_query`。
6. 主页面 `/` 返回 200；消费者登录、`POST /api/agent/ask`（这箱梨打过几次药）返回 `intent=pesticide, mode=workflow, citations=3`；智能体工作台 `/agent.html` 返回 200。
7. 角色首页入口：无头 Edge 截图确认消费者首页首屏出现深绿色「消费者助手」卡片；用农户账号（13900000001）和客服员工账号（13700000003）会话检查 `/farmer.html`、`/admin.html` 均出现 `.rai` 卡片，客服后台标题为「AI 智能体 · 客服助手」；角色卡示例链接 `/agent.html?ask=...&code=TY-2026-0912-DS` 能预填并自动提问。
8. 本轮未调用真实大模型提供方 API，Agent Loop 以模拟 OpenAI 兼容响应验证。

## 9. 与作业第 4 部分的对应

| 作业要求 | 对应实现 |
|---|---|
| 前端界面开发 | `agent.html` 三工作台与平台控制面；原平台的商城、溯源、农户工作台、运营后台均保留 |
| 后台逻辑与数据处理 | `agent-platform.js` + `agent.js` 工具 + SQLite 业务数据 + 会话/运行/动作/评测持久化 |
| AI Agent 功能实现 | 注册表、工具调用循环、会话记忆、多智能体委派、确认动作、护栏 |
| 前后端联动闭环 | 前端提交问题/动作 → `/api/agent/ask` 运行 → 步骤/引用/待确认动作返回 → 确认后工单写入 |
| 至少一个可运行原型 | `node scripts/bootstrap-demo.mjs` 启动，入口 `/`；`/agent.html` 为智能体工作台 |
| 智能体搭建说明 | 本文档：场景定位、定义/评判、提示词、知识库/工作流、测试、不足 |

## 10. 已知不足与边界

- **真实大模型 API 本轮未调用**；Agent 模式需要在运营后台「大模型设置」配置 API Key 后实测。未配置时为本地工作流，界面如实标注「工作流模式」。
- 物联网设备读数是按批次稳定派生的演示值；本地 SHA-256 哈希链不是真实联盟链/政务链；支付、物流、短信、银行结算均为演示状态；政府背书为派生展示，不是真实机构签名。详见 README 的「信任模型」与限制说明。
- 知识库为关键词检索，不是向量检索；内置评测只有 9 条。
- 多智能体为顺序 `delegate`，没有并行编排、消息总线或流式输出。
- SQLite 是单机文件数据库，仅适合课程演示；JSON 版的精简改造已经撤回，历史保留。
- 恢复时使用 `sqlite-compat.js` 替代 better-sqlite3 原生模块，运行要求改为 Node.js 24+；`argon2` 仍为原生模块，但安装时可使用预编译包。
- 其他未在本轮重测的旧边界：移动端/多浏览器视觉回归、地图 GPS、真实文件上传等（见 README 已知限制）。

## 11. 参考

1. Anthropic, *Building effective AI agents*：https://www.anthropic.com/research/building-effective-agents
2. OpenAI, *Defining agents*：https://developers.openai.com/zh-Hans/api/docs/guides/agents/define-agents
3. 腾讯云智能体开发平台，产品概述：https://cloud.tencent.com/document/product/1759/104193
4. 工信部人工智能标准化技术委员会 MIIT/TC1，智能体评测系列标准宣介：https://aihub.caict.ac.cn/docs/fzc7s3Ai3LmU
5. 中国信息通信研究院《智能体技术要求与评估方法》系列技术规范（公开报道）
6. 本项目《管理信息系统》期末大作业说明
