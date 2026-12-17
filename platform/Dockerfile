# 田源可信 · 智能体平台镜像
# Node.js 原生 HTTP + JSON 文件持久化，零运行时依赖
FROM node:22-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY lib ./lib
COPY data ./data
COPY config ./config
COPY public ./public
COPY scripts ./scripts

EXPOSE 8080

CMD ["node", "server.js"]
