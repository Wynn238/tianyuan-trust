# 田源可信 · 农产品溯源与助农电商平台

一个可运行的教学原型：**农产品溯源与助农电商智能服务平台**。消费者逛商城、查批次、扫码溯源；农户管理商品、批次、农事记录和订单；员工在后台完成审核、客服、财务、风控和权限管理。平台内包含一套可配置、可评测的 **AI 智能体能力模块**（内容生成、智能客服、溯源问答，支持工具调用、会话记忆与评测；见 [AI 智能体能力](#ai-智能体能力) 与 [platform/AGENT_PLATFORM.md](platform/AGENT_PLATFORM.md)）。

> 这是课程演示项目，不是生产系统。支付、物流、短信、真实区块链和真实大模型调用都没有接入；演示数据均为虚构或脱敏数据。

## 快速开始

### 方式一：一条命令（推荐）

需要先安装 **Node.js 24+、npm 和 Git**：

```bash
git clone https://github.com/Wynn238/tianyuan-trust.git
cd tianyuan-trust
node scripts/bootstrap-demo.mjs
```

脚本会自动完成：

1. 安装 `platform` 依赖
2. 首次生成演示数据库
3. 初始化演示账号口令
4. 启动服务并打开 <http://127.0.0.1:8848>

登录账号见 [ACCOUNTS.md](ACCOUNTS.md)。

没有 Git 也可以：下载仓库 ZIP，解压后进入目录，执行：

```bash
node scripts/bootstrap-demo.mjs
```

### 方式二：手动启动（开发调试）

```bash
cd platform
npm install
node server.js
```

第一次启动会生成 SQLite 数据库，但账号口令是随机的。停止服务后，设置自己的本地演示口令：

```powershell
# Windows PowerShell
$env:DEMO_PASSWORD = "你自己的本地口令"
node scripts/set-local-demo-passwords.mjs
node server.js
```

```bash
# macOS / Linux
DEMO_PASSWORD='你自己的本地口令' node scripts/set-local-demo-passwords.mjs
node server.js
```

然后打开 <http://127.0.0.1:8848>。

Windows 也可以直接双击根目录的 `启动平台.bat`。它使用系统安装的 Node.js 24+。

### 方式三：交给 AI Agent

把下面这段直接发给对方的 Agent：

```text
请在本机安装并运行 https://github.com/Wynn238/tianyuan-trust：
先检查 Node.js 24+、npm 和 Git，克隆仓库，执行 node scripts/bootstrap-demo.mjs，
等 http://127.0.0.1:8848/api/health 返回 200 后告诉我打开地址和 ACCOUNTS.md 的位置。
不要修改代码，不要提交，不要上传任何数据。
```

## 功能

| 模块 | 能力 |
|---|---|
| 消费者 | 搜索、筛选、商品详情、收藏、购物车、结算、订单、评价、再次购买、隐私授权、客服工单、扫码溯源、智能体问答 |
| 农户 | 入驻、商品、批次与赋码、农事记录上链、设备监测、AI 文案、订单、结算单、消息 |
| 运营后台 | 总览、订单、客服 360、客服工单、消费者/农户画像、审批历史、商品/农户审核、预警、链账本、地标、分账与对账、账号与角色、角色权限、审计日志、大模型设置 |
| AI 智能体能力 | 内容生成、智能客服、溯源问答；6 个配置化智能体、14 个注册工具、Agent Loop 工具调用、会话记忆、待确认动作、护栏、评测与运行记录；未配置大模型时使用显式标注的本地工作流模式 |
| 溯源链 | SHA-256 哈希链、链上校验、篡改演示、3D 旅程、批次档案 |

## AI 智能体能力

AI 智能体是「农产品溯源与助农电商智能服务平台」中的一项核心能力，而不是整个项目的替代定位：平台本身连接农户（合作社）与城市消费者，提供商城、溯源、农户工作台与运营后台；智能体在这个场景里承担内容生成、智能客服、溯源问答，并在内部实现可配置、可评测的 Agent 运行时。

- **角色首页显眼入口**：消费者首页（`/`）、农户工作台（`/farmer.html`）、员工后台（`/admin.html`）首屏都插入深绿色 AI 智能体卡片；消费者显示「消费者助手」，农户显示「农户经营助手」，员工按 `staffRole` 显示「平台运营/审核/质检/客服/财务/产地运营/系统管理员助手」的不同标题与说明。示例问句带 `ask` 与 `code` 参数直达 `/agent.html` 并自动提问；共享样式与逻辑在 `public/assets/role-ai.css`、`public/js/role-ai.js`。
- **智能体注册表**：`platform/config/agents.json` 定义 6 个智能体（编排、溯源、质检、冷链、内容、客服），每个都有 instructions、工具白名单和最大步数。
- **工具注册表**：`platform/lib/agent-platform.js` 注册 14 个工具（12 个只读查询 + `ticket_create` 写操作 + `delegate` 委派），工具带 JSON Schema 参数；模型通过 OpenAI 兼容的 `tools` / `tool_calls` 调用。
- **两种运行模式**：配置大模型后 `POST /api/agent/ask` 走 **Agent 模式**（模型自主决定工具调用，观察结果后继续，最多 6 步）；未配置大模型时回退本地确定性 **工作流模式**，并在 `/api/meta`、`/api/agent/platform` 和界面徽标中如实标记，不伪装成模型自主智能体。
- **记忆**：`agentSessions` 持久化会话，前端通过 `sessionId` 复用最近 8 轮上下文与批次码；`agentRuns` 记录步骤、工具、引用、耗时、Token、护栏与动作状态。
- **多智能体**：编排智能体可以 `delegate` 给 trace / quality / cold / content / service，子智能体只使用自己的工具白名单。
- **人工确认动作**：客服智能体调用 `ticket_create` 只生成 `pending` 动作；消费者在前端点「确认提交工单」后调用 `/api/agent/actions/:id/confirm` 才写入 `support_ticket` 并写审计，取消不会落库。
- **评测**：`POST /api/agent/evaluate` 运行 9 条内置评测用例，返回通过率、意图、引用、边界拒答、待确认动作与耗时；界面的「平台控制面」可一键运行；本地也可执行 `cd platform && npm run evaluate:agent`（不依赖 HTTP 服务）。
- **平台 API**：`GET /api/agent/platform`、`GET /api/agent/sessions`、`GET /api/agent/runs`（管理员）、`POST /api/agent/actions/:id/confirm|reject`、`POST /api/agent/evaluate`。

定义、评判标准、修改前后差距、提示词、知识库/工作流、测试记录和已知不足见 [platform/AGENT_PLATFORM.md](platform/AGENT_PLATFORM.md)。

## 信任模型：数据为什么可信

平台不把“上链”当成可信的同义词。哈希链只保证写入之后不可篡改，不保证写入之前是真的。所以原型把“可信”拆成四道校验，并明确区分**已实现**与**设计预留**，演示时不要把后者说成前者。

| 校验 | 要回答的问题 | 原型现状 |
|---|---|---|
| L1 空间 | 这块地是不是这块地 | **已实现**：农户在 Leaflet 地图上勾选地块，`plotGeo` 存 GeoJSON 多边形，服务端按球面多边形重算 `areaM2` |
| L2 采集 | 数据是机器采的还是人填的 | **已实现展示**：记录带 `method`（`iot` / `api` / 农户端），溯源页与农户端显示自动采集率；农户端另有「设备监测」卡展示五类设备状态与读数；真实 IoT 网关尚未接入 |
| L3 交叉 | 多源数据是否自相矛盾 | **部分实现**：链路完整性与检测结论参与评分；五源比对仍为设计 |
| L4 背书 | 有没有第三方为它负责 | **部分实现**：由检测报告与商品资质派生背书清单，展示签发方、编号、时间与摘要；签名是演示哈希，未接真实密钥 |

### 政府背书的三个落点

政府背书的价值不在于“政府说它好”，而在于把信任的生产交给了有法定职责、造假成本极高的主体。落到系统里是三件具体的事：

1. **监管节点**：链上除平台、农户、检测机构外，增加监管方节点，对抽检结果、合格证发放、处罚记录签名。后台“质检溯源专员”对应其操作者。
2. **三码合一**：承诺达标合格证、绿色/有机认证、平台溯源码在数据层绑定为同一批次的三条凭证，消费者扫一个码同时看到三条。
3. **抽检回写**：抽检不合格不只下架批次，还扣减主体可信度分，影响后续批次的流量与授信——把监管从“事后处罚”变成“事前约束”。

**边界**：政府背书不等于政府为每一颗菜担保。平台做的是把政府已经完成的监管动作（抽检、认证、合格证发放）变成可验证的链上凭证，让消费者看见“谁在什么时候为这批货签过字”。

> 名词说明：政府背书的农业区块链，上海叫**申农链**（市级政务区块链底座，市农业农村委推动）；**深农链**是深农集团（000061）的商业流通平台。两者性质不同，不要混用。

字段与接口约定见 [platform/SPEC.md](platform/SPEC.md) 第 3.4 节；后台对应能力见 [platform/FUNCTIONS.md](platform/FUNCTIONS.md) 第 5.3 节。可信度评分与背书清单实现在 [platform/lib/trust.js](platform/lib/trust.js)，溯源页与农户工作台都会显示分档与自动采集率。

## 技术栈

- Node.js 24+，原生 Node HTTP，无前端框架、无构建步骤
- SQLite WAL + `node:sqlite` 兼容层（`lib/sqlite-compat.js`，替代无法编译的 better-sqlite3 原生模块）
- Argon2 密码哈希
- HttpOnly Cookie 会话
- 原生 HTML / CSS / JavaScript
- 本地 Three.js、GSAP、Leaflet、图片和视频，不依赖 CDN
- 地块勾选使用浏览器 GPS + Leaflet；卫星/街道瓦片需要联网

## 角色与账号

平台有三类使用主体：

| 主体 | 入口 | 说明 |
|---|---|---|
| 消费者 | 首页、商城、个人中心 | 下单、评价、隐私、工单、溯源 |
| 农户 | `/farmer.html` | 只能访问自己的农户编号、商品、批次和订单 |
| 员工 | `/admin.html` | 七类员工角色，按权限点显示不同菜单 |

员工角色：平台超管、审核专员、质检溯源专员、客服、财务、产地运营、系统管理员。

完整权限矩阵和菜单见 [platform/FUNCTIONS.md](platform/FUNCTIONS.md)。

公开演示账号表见 [ACCOUNTS.md](ACCOUNTS.md)。

> 这是课程演示口令，任何拿到账号表的人都能登录后台。不要输入真实订单、手机号或个人信息；上线前必须换随机强密码。

## 演示数据

首次启动由 `platform/data/seed.js` 生成：

- 9 位正常农户 + 1 位待审核农户
- 9 款商品、12 个批次、56 条链上记录
- 13 笔订单、4 条预警
- 正例：`TY-2026-0912-DS` 链上校验通过
- 反例：`TY-2026-1120-DD` 间隔期不足；`DD2026112001` 冷链超温；`P09` 缺检测报告

运行时数据库是 `platform/data/tianyuan.sqlite`，不提交到 Git。

## 项目结构

```text
platform/
  server.js                 HTTP 服务、API、静态托管
  lib/                      数据库、认证、链、智能体、二维码
  data/seed.js              演示数据
  public/                   12 个页面与本地资源
  scripts/                  初始化、演示口令脚本
  FUNCTIONS.md              功能、角色、流程、状态
  SPEC.md                   数据模型与 API 约定
  DEPLOY_CLOUDBASE.md       云托管部署
scripts/bootstrap-demo.mjs  一条命令本地启动
tests/acceptance/           验收测试与快照
ACCOUNTS.md                 公开演示账号表
```

## 测试

先启动服务，然后：

```powershell
Copy-Item .acceptance.env.example .acceptance.env
# 编辑 .acceptance.env，填入本地账号
node --test tests/acceptance/phase0.test.mjs
node tests/acceptance/snapshot.mjs --check
```

`.acceptance.env` 已被 `.gitignore` 排除，不能提交。

## 已知限制

- 支付、退款、物流、短信、邮件和真实打款未接入；后台“标记已结”只是演示状态。
- 链是本地 SHA-256 哈希链，不是联盟链。
- 未配置大模型 Key 时，AI 智能体模块运行在本地确定性工作流模式（非模型自主 Agent）；配置 OpenAI 兼容 API Key 后 `/api/agent/ask` 自动切换 Agent 模式与工具调用循环。`/api/agent/content` 与 `/api/agent/service` 仍是确定性的工作流工具接口。
- 农户端「确认发货」只给演示提示，不生成真实运单。
- 商品主图和资质材料只记录元数据/内置图片，没有对象存储上传。
- 历史评价有少量记录缺少 `userId`，未做不可靠归因。
- 地块勾选调用浏览器定位，公网非 HTTPS 环境可能无法获得 GPS 权限；卫星瓦片也需要联网。
- 运行时数据库和账号口令不在仓库内；公开演示前请重新生成随机密码。

## 部署

GitHub Pages 不能运行 Node 后端。可使用 `platform/Dockerfile` 部署到 CloudBase、Render、Railway 或自己的服务器，步骤见 [platform/DEPLOY_CLOUDBASE.md](platform/DEPLOY_CLOUDBASE.md)。

Render：仓库根目录已提供 `render.yaml`，在 Render 选择该仓库的 Blueprint 即可，部署时填写 `DEMO_PASSWORD` 环境变量作为种子账号初始口令。免费实例空闲会休眠，且没有持久化磁盘；需要长期保留数据时请使用带持久卷的云托管或自建服务器。

阿里云：推荐轻量应用服务器或 ECS + Docker，步骤与持久化卷配置见 [platform/DEPLOY_ALIYUN.md](platform/DEPLOY_ALIYUN.md)，根目录也提供了 `docker-compose.yml`。

云托管容器磁盘通常是临时的；需要保留数据时挂载文件存储或改用云数据库。

## 许可与素材

- 自写代码：MIT，见 [LICENSE](LICENSE)。
- 第三方素材：照片、Three.js、GSAP 等许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 后台视觉方向参考 VibeFather `e-commerce-admin-dashboard`（CC BY-NC 4.0，非商业）；本仓库不包含其模板目录。
