# 部署到阿里云（轻量应用服务器 / ECS）

本项目是常驻 Node.js 进程 + 本地 JSON 状态文件（`platform/data/platform.json`），推荐**一台带公网 IP 的云服务器 + Docker**。部署完成后电脑可以关机，别人通过公网地址访问。

> 这是课程演示级部署：单个 Node 进程、单份 JSON 状态文件，不支持多实例并发写入。不要写入真实个人信息。

## 1. 服务器与安全组

- 产品：轻量应用服务器（更便宜）或 ECS；2 核 2G 足够，Ubuntu 22.04/24.04。
- 安全组放行入方向：`22`（SSH）、`8080`（应用）；配置域名 HTTPS 后再放行 `80`、`443`。

## 2. 安装 Docker 与 Git

```bash
ssh root@你的服务器公网IP
apt-get update
apt-get install -y docker.io docker-compose-v2 git
systemctl enable --now docker
```

## 3. 拉代码并启动

```bash
git clone https://github.com/Wynn238/tianyuan-trust.git
cd tianyuan-trust
docker compose up -d --build
```

默认不配置大模型，平台以**本地工作流模式**运行（界面会如实标注）；不需要任何账号或 API Key。

### 可选：启用真正的 Agent 模式

准备一个 OpenAI 兼容的 Chat Completions 接口（如 DeepSeek）。在服务器上设置环境变量后重启容器：

```bash
export LLM_ENABLED=true
export LLM_BASE_URL='https://api.deepseek.com/v1'
export LLM_MODEL='deepseek-chat'
export LLM_API_KEY='你的 Key'
docker compose up -d --build
```

注意：

- `LLM_API_KEY` 只注入内存，不会写进 `platform.json`；换机器或重启容器时需要重新提供。
- 启用后 `/api/agent/ask` 走 **Agent 模式**（模型自主工具调用循环）；模型调用失败会自动回退本地工作流，并在步骤里显示 warn。
- 不 export `LLM_API_KEY` 时，即使用 `LLM_ENABLED=true` 也只会在启动时被纠正为本地工作流。
- 不要使用前端页面里的“运行本地评测”来验证真实模型；它默认只跑本地工作流。管理员可以在服务器上设置 `useLLM: true` 手动调用评测接口，这会消耗 Token。

不用 Compose 时：

```bash
docker build -t tianyuan-agent-platform ./platform
docker run -d --name tianyuan-agent-platform --restart unless-stopped \
  -p 8080:8080 -v tianyuan-data:/app/data \
  -e HOST=0.0.0.0 -e PORT=8080 \
  tianyuan-agent-platform
```

- 数据卷 `tianyuan-data` 挂在 `/app/data`，保存演示数据、会话、运行记录、评测与工单动作。
- 更新代码：`git pull && docker compose up -d --build`，数据卷保留。
- 清空演示状态：停止容器后删除数据卷（会丢失会话/运行记录/工单）。

## 4. 访问与健康检查

- 入口：`http://你的公网IP:8080/`（自动跳转 `/agent.html`）
- 健康检查：`http://你的公网IP:8080/api/health` 返回 `{"ok":true,...}`
- 平台信息：`GET /api/agent/platform` 返回 6 个智能体、14 个工具与当前运行时。

## 5. 域名与 HTTPS（可选）

国内地域绑定域名使用 80/443 一般需要 ICP 备案；课程演示可直接用 `IP:8080`。Caddy 反向代理示例：

```caddy
example.com {
    reverse_proxy 127.0.0.1:8080
}
```

## 6. 备份

```bash
docker run --rm -v tianyuan-data:/data -v /opt:/backup alpine \
  sh -c "tar czf /backup/tianyuan-$(date +%F).tar.gz -C /data ."
```

长期多人并发使用不建议继续用 JSON 单文件；可替换为数据库并把运行状态外置。
