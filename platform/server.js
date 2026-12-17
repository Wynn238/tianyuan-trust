'use strict';
/**
 * 田源可信智能体平台 · 精简服务
 * 只提供：智能体工作台、智能体/工具注册信息、知识库、运行记录、评测、人工确认动作。
 * 业务背景（农产品溯源）仅作为工具数据和演示场景，不再提供商城、农户工作台或运营后台。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const store = require('./lib/store');
const agentPlatform = require('./lib/agent-platform');

const PORT = Number(process.env.PORT) || 8848;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
// 只公开平台工作台自身需要的静态文件，旧电商页面不再可访问
const PUBLIC_FILES = new Set(['/agent.html', '/assets/platform.css', '/assets/favicon.svg', '/js/agent.js']);

let db = null;

function applyLlmEnv(data) {
  const s = data.settings.llm;
  const env = process.env;
  if (env.LLM_BASE_URL) s.baseUrl = String(env.LLM_BASE_URL).trim();
  if (env.LLM_MODEL) s.model = String(env.LLM_MODEL).trim();
  if (env.LLM_API_KEY) s.apiKey = String(env.LLM_API_KEY).trim();
  if (env.LLM_TEMPERATURE !== undefined && Number.isFinite(Number(env.LLM_TEMPERATURE))) s.temperature = Number(env.LLM_TEMPERATURE);
  if (env.LLM_ENABLED === 'true') s.enabled = true;
  else if (env.LLM_ENABLED === 'false') s.enabled = false;
  else if (env.LLM_API_KEY) s.enabled = true;
  if (s.enabled && !s.apiKey) s.enabled = false;
}

function json(res, data, status = 200) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function fail(res, status, message, code = 'ERROR') {
  json(res, { error: { code, message } }, status);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch (e) {
        reject(Object.assign(new Error('请求体不是有效的 JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  if (pathname === '/' || pathname === '/index.html') {
    res.writeHead(302, { Location: '/agent.html', 'Cache-Control': 'no-store' });
    res.end();
    return true;
  }
  if (!PUBLIC_FILES.has(pathname)) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return true;
  }
  const file = path.join(PUBLIC_DIR, pathname.replace(/^\/+/, ''));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file)) return false;
  const body = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}

function demoBatches() {
  return db.batches.map((b) => {
    const p = db.products.find((x) => x.id === b.productId);
    const f = p ? db.farmers.find((x) => x.id === p.farmerId) : null;
    return {
      id: b.id, code: b.code, product: p ? p.name : '未命名商品',
      harvestedAt: b.harvestedAt, plot: b.plot,
      region: f && f.region ? `${f.region.province || ''}${f.region.city || ''}${f.region.county || ''}` : '',
    };
  }).sort((a, b) => String(b.harvestedAt).localeCompare(String(a.harvestedAt)));
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/health') {
    const info = agentPlatform.platformInfo(db);
    return json(res, { ok: true, time: new Date().toISOString(), mode: info.runtime.mode, llm: info.runtime.llmEnabled });
  }
  if (method === 'GET' && pathname === '/api/agent/platform') {
    return json(res, agentPlatform.platformInfo(db));
  }
  if (method === 'GET' && pathname === '/api/agent/demo') {
    return json(res, { batches: demoBatches() });
  }
  if (method === 'GET' && pathname === '/api/agent/kb') {
    return json(res, { items: db.kb.map((k) => ({ id: k.id, title: k.title, tags: k.tags || [], content: k.content })), total: db.kb.length });
  }
  if (method === 'GET' && pathname === '/api/agent/runs') {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const items = agentPlatform.listRuns(db, { limit }).map((r) => ({
      id: r.id, at: r.at, question: r.question, agent: r.agent || 'orchestrator', mode: r.mode, engine: r.engine, model: r.model,
      intent: r.intent, intentLabel: r.intentLabel, toolsUsed: r.toolsUsed || [], elapsed: r.elapsed,
      confidence: r.confidence, stepCount: (r.steps || []).length,
      actions: r.actions || [], guardrailsOk: !!(r.guardrails && r.guardrails.ok), usage: r.usage || null,
    }));
    return json(res, { items, total: db.agentRuns.length });
  }
  if (method === 'POST' && pathname === '/api/agent/ask') {
    const body = await readBody(req);
    const question = String(body.question || '').trim();
    if (!question) return fail(res, 400, '问题不能为空');
    if (question.length > 2000) return fail(res, 400, '问题过长，请控制在 2000 字以内');
    const agentId = body.agentId ? String(body.agentId).slice(0, 40) : 'orchestrator';
    if (!agentPlatform.AGENTS_CONFIG.agents.some((a) => a.id === agentId)) return fail(res, 400, '智能体不存在', 'AGENT_NOT_FOUND');
    try {
      const result = await agentPlatform.runTask(db, {
        question,
        agentId,
        code: body.code ? String(body.code).slice(0, 40) : undefined,
        sessionId: body.sessionId ? String(body.sessionId).slice(0, 64) : undefined,
      });
      return json(res, result);
    } catch (e) {
      return fail(res, 500, e.message || '智能体运行失败', 'AGENT_ERROR');
    }
  }
  const actionMatch = pathname.match(/^\/api\/agent\/actions\/([^/]+)\/(confirm|reject)$/);
  if (method === 'POST' && actionMatch) {
    const body = await readBody(req);
    const sessionId = String(body.sessionId || '').slice(0, 64);
    try {
      const out = agentPlatform.resolveAction(db, decodeURIComponent(actionMatch[1]), { sessionId, approve: actionMatch[2] === 'confirm' });
      return json(res, { ok: true, ...out });
    } catch (e) {
      return fail(res, e.status || 400, e.message || '动作处理失败');
    }
  }
  if (method === 'POST' && pathname === '/api/agent/evaluate') {
    const body = await readBody(req);
    try {
      // 默认评测本地确定性工作流；显式 useLLM=true 且已配置大模型时才评测 Agent Loop，避免误触发模型费用
      const useLLM = body.useLLM === true && !!(db.settings.llm.enabled && db.settings.llm.apiKey);
      const report = await agentPlatform.evaluate(db, { forceLocal: !useLLM });
      return json(res, report);
    } catch (e) {
      return fail(res, 500, e.message || '评测失败', 'EVAL_ERROR');
    }
  }
  return fail(res, 404, '接口不存在', 'NOT_FOUND');
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (e) { return fail(res, 400, '无效的路径'); }
  if (pathname.startsWith('/api/')) {
    try {
      return await handleApi(req, res, url);
    } catch (e) {
      if (!res.headersSent) fail(res, e.status || 500, e.message || '服务器内部错误');
      else res.end();
      if (!e.status) console.error('[api]', e);
      return;
    }
  }
  if (!serveStatic(req, res, pathname)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('页面不存在。智能体平台入口：/agent.html');
  }
}

/** 启动服务；测试可直接传入 port=0 在同一进程内启动。 */
function start({ port = PORT, host = HOST } = {}) {
  db = store.load();
  applyLlmEnv(db);
  const server = http.createServer((req, res) => { handle(req, res).catch((e) => { console.error('[server]', e); if (!res.headersSent) fail(res, 500, '服务器内部错误'); else res.end(); }); });
  server.listen(port, host, () => {
    const actualPort = server.address().port;
    const info = agentPlatform.platformInfo(db);
    console.log(`\n  田源可信智能体平台已启动：http://${host}:${actualPort}/agent.html`);
    console.log(`  运行时：${info.runtime.modeLabel}（${info.runtime.llmEnabled ? info.runtime.model : '未配置大模型，本地工作流兜底'}）`);
    console.log(`  智能体 ${info.agents.length} 个 · 工具 ${info.tools.length} 个 · 状态文件 ${store.STATE_PATH}\n`);
  });
  return server;
}

if (require.main === module) {
  const server = start();
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 500).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

module.exports = { start };
