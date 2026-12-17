# 部署到阿里云（轻量应用服务器 / ECS）

本项目是常驻 Node.js 进程 + SQLite，推荐用**一台带公网 IP 的云服务器 + Docker**。部署完成后电脑可以关机，别人通过公网地址访问；数据保存在服务器磁盘上。

不推荐用阿里云 OSS 静态托管或函数计算 FC：前者跑不了 Node 后端，后者没有稳定的本地磁盘，SQLite 数据会丢。

## 1. 购买与安全组

- 产品：轻量应用服务器（更便宜）或 ECS。
- 配置：2 核 2G 足够；系统选 Ubuntu 22.04 / 24.04 最省事。
- 地域：选离用户近的（如华东/华北/华南）。
- 在学生认证/活动页确认价格与优惠，以购买页为准。
- 控制台放行入方向端口：`22`（SSH）、`8080`（应用）；如果后面配了域名和 HTTPS，再放行 `80`、`443`。

## 2. 登录服务器安装 Docker 与 Git

```bash
ssh root@你服务器公网IP
apt-get update
apt-get install -y docker.io docker-compose-v2 git
systemctl enable --now docker
```

如果 `docker-compose-v2` 装不上，用下面手动 `docker run` 的方式，不需要 Compose。

## 3. 拉代码

```bash
git clone https://github.com/Wynn238/tianyuan-trust.git
cd tianyuan-trust
```

## 4. 运行

先设一个自己记得住的初始口令（不要用 123456），它只影响首次初始化数据库时的种子账号：

```bash
export DEMO_PASSWORD='换成你的口令'
docker compose up -d --build
```

或者不用 Compose：

```bash
docker build -t tianyuan-trust ./platform
docker run -d --name tianyuan-trust --restart unless-stopped \
  -p 8080:8080 \
  -v tianyuan-data:/app/data \
  -e NODE_ENV=production \
  -e HOST=0.0.0.0 \
  -e PORT=8080 \
  -e DEMO_PASSWORD='换成你的口令' \
  tianyuan-trust
```

说明：

- 必须用**命名卷** `tianyuan-data:/app/data`，不要把一个空的宿主机目录直接挂到 `/app/data`，否则会覆盖镜像里的 `seed.js`，首次启动会失败。
- 数据在卷里持久化；容器重建、服务器重启都不丢。
- 更新代码：`git pull && docker compose up -d --build`，数据卷保留。

## 5. 访问

- 首页：`http://你的公网IP:8080`
- 健康检查：`http://你的公网IP:8080/api/health`，返回 `{"ok":true,...}` 即成功。
- 登录：用 `ACCOUNTS.md` 里的账号手机号 + 你在 `DEMO_PASSWORD` 里设置的口令。

## 6. 域名与 HTTPS（可选但建议）

- 国内地域（如华东、华北）绑定域名使用 80/443 需要完成 ICP 备案；仅用 `IP:8080` 做课程演示一般可以直接访问。
- **浏览器定位（农户端「在地图上勾选地块」）要求 HTTPS**；如果演示需要现场用 GPS 勾地，请配置域名与 HTTPS（Nginx/Caddy 反向代理到 8080）。
- 域名、证书、备案以阿里云控制台为准；香港地域可免备案但国内访问延迟更高。

Caddy 反向代理示例（把 `example.com` 换成已解析到服务器的域名）：

```caddy
example.com {
    reverse_proxy 127.0.0.1:8080
}
```

## 7. 安全与备份

- 公开演示前查清楚 `DEMO_PASSWORD`，不要公开 `ACCOUNTS.md` 里的口令；演示结束可关机或释放实例。
- 这是课程演示系统，不要录入真实订单、手机号和身份证等个人信息。
- 备份 SQLite：

```bash
docker run --rm -v tianyuan-data:/data -v /opt:/backup alpine \
  sh -c "tar czf /backup/tianyuan-$(date +%F).tar.gz -C /data ."
```

- 如需更长期、多人并发使用，建议把 SQLite 换成云数据库（RDS/PolarDB）后再做多实例；单机 SQLite 只适合演示。
