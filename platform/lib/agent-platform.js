'use strict';
/**
 * 田源可信智能体平台（Agent Platform）
 *
 * 平台能力：
 * - Agent registry：配置化定义编排智能体与专业子智能体
 * - Tool registry：带 JSON Schema 的工具，区分只读与写操作
 * - Runtime：大模型参与工具调用循环（plan → act → observe → repeat → answer）；
 *   未配置大模型时回退到确定性工作流，并显式标记 mode=workflow
 * - Memory：会话持久化，支持批次记忆与多轮追问
 * - Multi-agent：orchestrator 通过 delegate 委派 trace/quality/cold/content/service
 * - Human-in-the-loop：ticket_create 先生成 pendingAction，用户确认后执行
 * - Guardrails：内容边界、长度、引用要求；LLM 输出不合规自动回退本地工作流
 * - Evaluation：内置评测集，输出通过率、意图、引用、动作与耗时
 * - Observability：runs / sessions / actions 持久化，管理员可查
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const legacy = require('./agent');
const trust = require('./trust');
const store = require('./store');

const CONFIG_DIR = path.join(__dirname, '..', 'config');
const AGENTS_CONFIG = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'agents.json'), 'utf8'));
const EVAL_CASES = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'eval-cases.json'), 'utf8'));
const AGENTS = new Map(AGENTS_CONFIG.agents.map((a) => [a.id, a]));
const WORKERS = AGENTS_CONFIG.agents.filter((a) => a.id !== 'orchestrator');

/* ---------------- 基础 ---------------- */
function nowIso() { return new Date().toISOString(); }
function newId(prefix) { return prefix + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'); }
function ensureArrays(db) {
  for (const k of ['agentSessions', 'agentRuns', 'agentActions', 'agentEvals']) {
    if (!Array.isArray(db[k])) db[k] = [];
  }
}
function safeText(v, max = 2000) { return String(v == null ? '' : v).slice(0, max); }
function mergeCitations(list, more) {
  const out = Array.isArray(list) ? list.slice() : [];
  for (const c of more || []) {
    if (!c) continue;
    if (!out.some((x) => x.label === c.label && x.source === c.source && String(x.at || '') === String(c.at || ''))) out.push(c);
  }
  return out;
}
function agentOf(id) { return AGENTS.get(id) || AGENTS.get('orchestrator'); }
function modeLabel(mode) { return mode === 'agent' ? 'Agent 模式（模型自主规划并调用工具）' : '工作流模式（确定性编排）'; }
function workerForIntent(intent) {
  if (['pesticide', 'trace'].includes(intent)) return 'trace';
  if (['test', 'chain', 'alert'].includes(intent)) return 'quality';
  if (intent === 'logistics') return 'cold';
  if (intent === 'content') return 'content';
  if (['policy', 'price', 'recommend'].includes(intent)) return 'service';
  return 'orchestrator';
}

/* ---------------- 工具注册表 ---------------- */
function getBatch(ctx, code) {
  const c = code || (ctx.args && ctx.args.code) || ctx.code || (ctx.session && ctx.session.code);
  if (!c) throw new Error('未识别到批次码，请提供批次码（例如 TY-2026-0912-DS）');
  const batchCtx = legacy.ctxOf(ctx.db, String(c).toUpperCase());
  if (!batchCtx) throw new Error(`未找到批次 ${c}`);
  return batchCtx;
}

function toolOut(summary, data, citations) {
  return { summary, data: data || {}, citations: Array.isArray(citations) ? citations : [] };
}

const TOOLS = {
  trace_query: {
    label: '溯源查询',
    description: '读取指定批次的产地、生产者、采收信息与链上记录概况。参数：code 批次码，例如 TY-2026-0912-DS。',
    readOnly: true,
    parameters: { type: 'object', properties: { code: { type: 'string', description: '批次码，例如 TY-2026-0912-DS' } }, additionalProperties: false },
    handler: (ctx) => {
      const b = getBatch(ctx);
      return toolOut(`批次 ${b.batch.code}：${b.product.name}，生产者 ${b.farmer.name}`, legacy.toolTrace(b),
        [{ label: `批次 ${b.batch.code}`, source: `${b.records.length} 条链上记录`, at: b.batch.harvestedAt }]);
    },
  },
  pesticide_check: {
    label: '用药与间隔期',
    description: '读取批次的用药/防疫记录，并按标签间隔期核算距采收天数。参数：code 批次码。',
    readOnly: true,
    parameters: { type: 'object', properties: { code: { type: 'string' } }, additionalProperties: false },
    handler: (ctx) => {
      const b = getBatch(ctx);
      const ps = legacy.toolPesticides(b);
      return toolOut(`共 ${ps.length} 条用药记录`, ps, ps.map((p) => ({ label: `${p.title}（${p.at}）`, source: `记录 ${p.recordId}`, at: p.at })));
    },
  },
  trust_assess: {
    label: '可信度评分',
    description: '读取批次可信度分、A–D 档、自动采集率、背书清单与核对项。参数：code 批次码。',
    readOnly: true,
    parameters: { type: 'object', properties: { code: { type: 'string' } }, additionalProperties: false },
    handler: (ctx) => {
      const b = getBatch(ctx);
      const ch = legacy.toolChain(b);
      const t = trust.of(b.batch, b.product, b.records, b.tests, ch.ok);
      const cites = (t.endorsements || []).map((e) => ({ label: `${e.label} · ${e.issuer}`, source: e.refNo || e.type, at: e.signedAt }));
      return toolOut(`可信度 ${t.grade} · ${t.score} 分，自动采集率 ${Math.round((t.autoRate || 0) * 100)}%`, {
        score: t.score, grade: t.grade, autoRate: t.autoRate, checklist: t.checklist,
        endorsements: (t.endorsements || []).map((e) => ({ label: e.label, issuer: e.issuer, refNo: e.refNo, signedAt: e.signedAt })),
      }, cites);
    },
  },
  test_report: {
    label: '检测报告',
    description: '读取批次检测报告的机构、编号、结论与逐项限量对比。参数：code 批次码。',
    readOnly: true,
    parameters: { type: 'object', properties: { code: { type: 'string' } }, additionalProperties: false },
    handler: (ctx) => {
      const b = getBatch(ctx);
      const ts = legacy.toolTests(b);
      return toolOut(`检测报告 ${ts.length} 份`, ts, ts.map((t) => ({ label: `检测报告 ${t.reportNo}`, source: t.lab, at: t.at })));
    },
  },
  chain_verify: {
    label: '链上存证核验',
    description: '对批次记录重新计算哈希链并返回是否一致、区块高度与交易号。参数：code 批次码。',
    readOnly: true,
    parameters: { type: 'object', properties: { code: { type: 'string' } }, additionalProperties: false },
    handler: (ctx) => {
      const b = getBatch(ctx);
      const ch = legacy.toolChain(b);
      return toolOut(`哈希链${ch.ok ? '校验通过' : '校验异常'}，共 ${ch.total} 条`, ch,
        [{ label: `区块 #${ch.height} 交易 ${ch.tx}`, source: '哈希链', at: b.records[b.records.length - 1] && b.records[b.records.length - 1].at }]);
    },
  },
  alert_scan: {
    label: '质量预警扫描',
    description: '扫描平台当前 open 状态的质检/冷链预警，返回等级、标题与详情。参数：无。',
    readOnly: true,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: (ctx) => {
      const alerts = legacy.toolScan(ctx.db);
      return toolOut(`当前 ${alerts.length} 项待处置预警`, alerts, alerts.map((a) => ({ label: a.title, source: `预警 ${a.id}`, at: a.at })));
    },
  },
  cold_trace: {
    label: '冷链轨迹',
    description: '读取批次运单、承运商与冷链节点温度记录，返回超温节点。参数：code 批次码。',
    readOnly: true,
    parameters: { type: 'object', properties: { code: { type: 'string' } }, additionalProperties: false },
    handler: (ctx) => {
      const b = getBatch(ctx);
      const c = legacy.toolCold(b);
      if (!c) throw new Error('该批次暂无运单或冷链记录');
      return toolOut(`运单 ${c.waybill}，共 ${c.checkpoints.length} 个节点，超温 ${c.over} 次`, c,
        [{ label: `运单 ${c.waybill}`, source: '冷链记录', at: c.checkpoints[c.checkpoints.length - 1] && c.checkpoints[c.checkpoints.length - 1].at }]);
    },
  },
  order_lookup: {
    label: '订单查询',
    description: '按订单号查询演示订单的状态、金额与商品（全部为虚构演示数据）。参数：orderNo 订单号。',
    readOnly: true,
    parameters: { type: 'object', properties: { orderNo: { type: 'string', description: '订单号，例如 DD2026112303' } }, additionalProperties: false },
    handler: (ctx) => {
      const no = String((ctx.args && ctx.args.orderNo) || legacy.extractOrder(ctx.question || '', null) || '').trim();
      if (!no) throw new Error('请提供订单号');
      const o = ctx.db.orders.find((x) => x.no === no || x.id === no);
      if (!o) throw new Error('订单不存在');
      return toolOut(`订单 ${o.no} 当前状态：${o.status}`, { no: o.no, status: o.status, amount: o.totalAmount, batchId: o.batchId, items: (o.items || []).map((i) => ({ name: (i.productSnapshot && i.productSnapshot.name) || '商品', qty: i.qty })) }, []);
    },
  },
  price_compose: {
    label: '价格构成',
    description: '读取商品价格拆分（地头价、检测、冷链、平台服务费等）。参数：code 批次码或 productId。',
    readOnly: true,
    parameters: { type: 'object', properties: { code: { type: 'string' }, productId: { type: 'string' } }, additionalProperties: false },
    handler: (ctx) => {
      let p = null;
      if (ctx.args && ctx.args.code) { try { p = getBatch(ctx).product; } catch (e) { /* ignore */ } }
      if (!p && ctx.args && ctx.args.productId) p = ctx.db.products.find((x) => x.id === ctx.args.productId);
      if (!p) throw new Error('缺少商品或批次信息');
      return toolOut(`${p.name} 售价 ${p.price} 元`, legacy.toolPrice(ctx.db, p), []);
    },
  },
  product_search: {
    label: '商品检索',
    description: '按预算检索在售商品，返回名称、价格、评分与卖点。参数：maxPrice 可选。',
    readOnly: true,
    parameters: { type: 'object', properties: { maxPrice: { type: 'number' } }, additionalProperties: false },
    handler: (ctx) => {
      const max = Number((ctx.args && ctx.args.maxPrice) || 120);
      const list = ctx.db.products.filter((p) => p.status === 'on' && p.price <= max).sort((a, b) => b.ratingAvg - a.ratingAvg).slice(0, 3);
      return toolOut(`预算 ${max} 元命中 ${list.length} 款`, list.map((p) => ({ id: p.id, name: p.name, price: p.price, ratingAvg: p.ratingAvg })), []);
    },
  },
  kb_search: {
    label: '知识库检索',
    description: '检索平台规则库（售后、赔付、冷链、结算、隐私、溯源口径等）。参数：query 查询词，top 可选。',
    readOnly: true,
    parameters: { type: 'object', properties: { query: { type: 'string' }, top: { type: 'number' } }, additionalProperties: false },
    handler: (ctx) => {
      const q = String((ctx.args && ctx.args.query) || ctx.question || '');
      const hits = legacy.toolKB(ctx.db, q, Number((ctx.args && ctx.args.top) || 3));
      return toolOut(hits.length ? `命中 ${hits.length} 条知识库` : '知识库无命中', hits.map((h) => ({ id: h.id, title: h.title, content: h.content })),
        hits.map((h) => ({ label: h.title, source: h.id, at: null })));
    },
  },
  content_generate: {
    label: '生成商品内容',
    description: '基于商品与批次档案生成朋友圈/小红书/详情页文案例子。参数：productId、batchId、channel。',
    readOnly: true,
    parameters: { type: 'object', properties: { productId: { type: 'string' }, batchId: { type: 'string' }, channel: { type: 'string' } }, additionalProperties: false },
    handler: (ctx) => {
      let batch = null;
      if (ctx.args && ctx.args.batchId) batch = ctx.db.batches.find((b) => b.id === ctx.args.batchId || b.code === ctx.args.batchId);
      if (!batch && ctx.code) batch = ctx.db.batches.find((b) => b.code === ctx.code);
      const productId = (ctx.args && ctx.args.productId) || (batch && batch.productId) || ctx.db.products[0].id;
      const c = legacy.contentLocal(ctx.db, productId, batch ? batch.id : null, (ctx.args && ctx.args.channel) || '朋友圈', (ctx.args && ctx.args.tone));
      return toolOut(`生成「${c.title}」`, c, []);
    },
  },
  ticket_create: {
    label: '创建客服工单',
    description: '写操作（需用户确认）：根据当前会话创建客服/售后工单。参数：subject 必填，description 可选，orderNo 可选，type 可选。',
    readOnly: false,
    parameters: {
      type: 'object',
      properties: { subject: { type: 'string' }, description: { type: 'string' }, orderNo: { type: 'string' }, type: { type: 'string' } },
      required: ['subject'],
      additionalProperties: false,
    },
    handler: (ctx) => {
      if (!ctx.session) throw new Error('缺少会话上下文，无法创建工单');
      const args = ctx.args || {};
      const subject = safeText(args.subject || '智能体客服工单', 80);
      const description = safeText(args.description || ctx.question || '', 800);
      let orderId = '';
      if (args.orderNo) {
        const o = ctx.db.orders.find((x) => x.no === args.orderNo || x.id === args.orderNo);
        if (!o) throw new Error('订单不存在');
        orderId = o.id;
      }
      const pending = {
        tool: 'ticket_create',
        args: { subject, description, type: safeText(args.type || 'ai_handoff', 20), orderId },
        summary: `提交客服工单：${subject}`,
      };
      if (ctx.dryRun) {
        const dryAction = { id: 'dry', status: 'pending', ...pending, sessionId: ctx.session.id };
        return Object.assign(toolOut('已生成待确认的客服工单（评测模式，未写入）', { pendingAction: dryAction }, []), { pendingAction: dryAction });
      }
      ensureArrays(ctx.db);
      const action = { id: newId('AA'), sessionId: ctx.session.id, userId: null, tool: pending.tool, args: pending.args, summary: pending.summary, status: 'pending', createdAt: nowIso(), resolvedAt: null, result: null };
      ctx.db.agentActions.push(action);
      return Object.assign(toolOut('已生成待确认的客服工单，等待用户确认后才会提交', { pendingAction: action }, []), { pendingAction: action });
    },
  },
  delegate: {
    label: '分派子智能体',
    description: '把专项子任务交给专业子智能体处理。参数：agentId（trace/quality/cold/content/service）、task 任务描述、code 可选批次码。',
    readOnly: true,
    parameters: {
      type: 'object',
      properties: { agentId: { type: 'string', enum: WORKERS.map((w) => w.id) }, task: { type: 'string' }, code: { type: 'string' } },
      required: ['agentId', 'task'],
      additionalProperties: false,
    },
    handler: null, // 由 executeTool 特殊处理（需要 runtime 回调）
  },
};

/* ---------------- 工具执行 ---------------- */
async function executeTool(name, args, ctx) {
  const def = TOOLS[name];
  if (!def) return { summary: `工具 ${name} 不存在`, data: {}, citations: [], status: 'warn', error: true };
  if (!(ctx.allowedTools || []).includes(name)) return { summary: `当前智能体无权调用工具 ${name}`, data: {}, citations: [], status: 'warn', error: true };
  if (name === 'delegate') {
    const workerId = args && args.agentId;
    const worker = AGENTS.get(workerId);
    if (!worker || worker.id === 'orchestrator') return { summary: '无效的子智能体', data: {}, citations: [], status: 'warn', error: true };
    if (!ctx.runtime || typeof ctx.runtime.callAgent !== 'function') return { summary: '委派运行时不可用', data: {}, citations: [], status: 'warn', error: true };
    try {
      const out = await ctx.runtime.callAgent(workerId, String((args && args.task) || ctx.question || ''), (args && args.code) || ctx.code);
      return {
        summary: `「${worker.name}」已完成：${out.answer}`,
        data: { agentId: workerId, answer: out.answer },
        citations: out.citations || [],
        workerSteps: out.steps || [],
        actions: out.actions || [],
        status: 'done',
      };
    } catch (e) {
      return { summary: `子智能体 ${worker.name} 调用失败：${e.message}`, data: {}, citations: [], status: 'warn', error: true };
    }
  }
  try {
    const out = await def.handler({ ...ctx, args: args || {} });
    return Object.assign({ data: {}, citations: [], status: 'done' }, out);
  } catch (e) {
    return { summary: `工具调用失败：${e.message}`, data: {}, citations: [], status: 'warn', error: true };
  }
}

/* ---------------- 大模型调用 ---------------- */
async function chatCompletion(db, messages, tools) {
  const s = db.settings.llm;
  const timeoutMs = AGENTS_CONFIG.engine.requestTimeoutMs || 25000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const payload = { model: s.model, temperature: Number(s.temperature) || 0.2, messages };
    if (tools && tools.length) { payload.tools = tools; payload.tool_choice = 'auto'; }
    const res = await fetch(`${String(s.baseUrl).replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey}` },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`模型接口返回 ${res.status}`);
    const data = await res.json();
    const message = data.choices && data.choices[0] && data.choices[0].message;
    if (!message) throw new Error('模型没有返回 message');
    return { message, usage: data.usage || null };
  } finally {
    clearTimeout(timer);
  }
}

function openAITools(agent) {
  return (agent.tools || []).map((name) => {
    const def = TOOLS[name];
    if (!def) return null;
    return { type: 'function', function: { name, description: def.description, parameters: def.parameters } };
  }).filter(Boolean);
}

function buildSystemPrompt(agent) {
  return `${agent.instructions}

【平台统一运行规范】
1. 你是智能体平台中的「${agent.name}」，可用工具由系统随请求提供，工具调用结果才是事实来源。
2. 不得编造批次、检测值、记录编号、哈希、农户或订单信息；缺失时要明确说明缺失。
3. 意图相关的事实性问题先调用工具再回答；回答用中文短段落，先结论后依据，并保留工具返回的引用信息。
4. 写操作（如 ticket_create）会进入待用户确认状态，你不能声称已经提交成功。
5. 任何疾病治疗、保健功效、投资建议、绝对化承诺一律拒绝并说明能力边界。
当前日期：${new Date().toISOString().slice(0, 10)}。`;
}

function addUsage(total, u) {
  if (!u) return total;
  for (const k of ['prompt_tokens', 'completion_tokens', 'total_tokens']) total[k] = (total[k] || 0) + (Number(u[k]) || 0);
  return total;
}

function compactToolResult(exec) {
  const payload = { summary: exec.summary || '', data: exec.data || {}, citations: exec.citations || [] };
  if (exec.pendingAction) payload.pendingAction = { id: exec.pendingAction.id, status: exec.pendingAction.status, summary: exec.pendingAction.summary };
  const text = JSON.stringify(payload);
  const max = AGENTS_CONFIG.engine.maxToolResultChars || 3000;
  return text.length > max ? text.slice(0, max) + '…[截断]' : text;
}

/* ---------------- 运行时：LLM Agent Loop ---------------- */
async function runLlmAgent(db, { agentId, question, code, history, session, actor, dryRun, depth = 0 }) {
  const agent = agentOf(agentId);
  const tools = openAITools(agent);
  const messages = [{ role: 'system', content: buildSystemPrompt(agent) }];
  if (depth === 0 && Array.isArray(history)) {
    for (const h of history.slice(-(AGENTS_CONFIG.engine.maxHistoryTurns || 8) * 2)) {
      if ((h.role === 'user' || h.role === 'assistant') && h.content) messages.push({ role: h.role, content: safeText(h.content, 2000) });
    }
  }
  messages.push({ role: 'user', content: `用户任务：${question}${code ? `\n当前批次码：${code}` : ''}` });

  const maxSteps = Math.min(8, agent.maxSteps || AGENTS_CONFIG.engine.maxSteps || 6);
  const steps = [];
  let citations = [];
  let data = {};
  let actions = [];
  let usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const toolsUsed = [];

  for (let i = 0; i < maxSteps; i += 1) {
    const { message, usage: u } = await chatCompletion(db, messages, tools);
    addUsage(usage, u);
    if (message.tool_calls && message.tool_calls.length) {
      messages.push({ role: 'assistant', content: message.content || null, tool_calls: message.tool_calls });
      for (const tc of message.tool_calls) {
        const name = tc.function && tc.function.name;
        let args = {};
        try { args = JSON.parse((tc.function && tc.function.arguments) || '{}'); } catch (e) { args = {}; }
        const def = TOOLS[name];
        const allowed = (agent.tools || []).includes(name);
        const exec = allowed ? await executeTool(name, args, {
          db, actor, session, dryRun, question, code: (args && args.code) || code, agentId, allowedTools: agent.tools || [],
          runtime: {
            callAgent: (workerId, task, workerCode) => runLlmAgent(db, { agentId: workerId, question: task, code: workerCode || code, history: [], session, actor, dryRun, depth: depth + 1 }),
          },
        }) : { summary: `当前智能体无权调用工具 ${name}`, data: {}, citations: [], status: 'warn', error: true };
        if (exec.citations && exec.citations.length) citations = mergeCitations(citations, exec.citations);
        if (exec.workerSteps && exec.workerSteps.length) steps.push(...exec.workerSteps);
        if (exec.pendingAction) actions.push(exec.pendingAction);
        if (exec.actions && exec.actions.length) actions.push(...exec.actions);
        if (exec.data && exec.data.code) data.code = exec.data.code;
        toolsUsed.push(name);
        steps.push({ agent: agentId, key: 'tool', label: def ? def.label : name, tool: name, detail: exec.summary || '', status: exec.status || 'done' });
        messages.push({ role: 'tool', tool_call_id: tc.id, content: compactToolResult(exec) });
      }
      continue;
    }
    const answer = String(message.content || '').trim();
    if (!answer) throw new Error('模型没有返回最终回答');
    steps.push({ agent: agentId, key: 'answer', label: `${agent.name}汇总回答`, tool: 'llm', detail: `模型 ${db.settings.llm.model} 生成`, status: 'done' });
    const hint = legacy.askLocal(db, question, code || null);
    return {
      answer, citations, steps, data, usage, actions,
      toolsUsed: [...new Set(toolsUsed)],
      intent: hint.intent, intentLabel: hint.intentLabel, confidence: 0.9,
      followups: hint.followups || [], agent: agentId,
    };
  }
  throw new Error(`超过最大步骤数（${maxSteps}）仍未得到最终回答`);
}

/* ---------------- 运行时：本地确定性工作流 ---------------- */
function localWorkflow(db, { question, code, session, actor, dryRun, agentId }) {
  const q = String(question || '').trim();
  const selected = agentId && agentId !== 'orchestrator' && AGENTS.has(agentId) ? agentId : null;
  const actionRe = /(转人工|人工客服|投诉|工单|反馈|找客服)/;
  const wantsAction = actionRe.test(q);
  const ownedIntents = {
    trace: ['pesticide', 'trace'],
    quality: ['test', 'chain', 'alert'],
    cold: ['logistics'],
    content: ['content'],
    service: ['policy', 'price', 'recommend'],
  };
  let effectiveCode = code || (session && session.code) || null;
  const extracted = legacy.extractCode(q, db, null);
  if (extracted) effectiveCode = extracted;
  const res = legacy.askLocal(db, q, effectiveCode);
  let answer = res.answer || '';
  const actions = [];
  const run = { ...res };

  // 用户在工作台明确选择一个专业智能体时：本地模式只允许它在自己的职责范围内回答
  if (selected) {
    const w = agentOf(selected);
    if (/(你是谁|能做什么|会做什么|能干什么|怎么用|介绍一下)/.test(q)) {
      return {
        ...run, intent: 'about', intentLabel: '能力介绍', confidence: 0.92,
        answer: `我是「${w.name}」，${w.description} 我负责的角色是「${w.role}」，可用工具：${(w.tools || []).join('、')}。请直接告诉我你的任务。`,
        citations: [], followups: [], actions: [],
        data: effectiveCode ? { code: effectiveCode } : {},
        steps: [{ agent: selected, key: 'about', label: '能力介绍', tool: 'agent.profile', detail: `${w.name} · ${w.role}`, status: 'done' }],
        toolsUsed: ['agent.profile'], mode: 'workflow', engine: 'local', agent: selected, elapsed: 0,
      };
    }
    const allowed = (ownedIntents[selected] || []).includes(res.intent) || res.intent === 'boundary' || (selected === 'service' && wantsAction);
    if (!allowed) {
      const targetId = wantsAction ? 'service' : workerForIntent(res.intent);
      const targetName = agentOf(targetId).name;
      return {
        ...run, answer: `我是「${w.name}」，只负责${String(w.description || '').replace(/。$/, '')}。这个问题更适合交给「${targetName}」处理；请在工作台上方切换智能体，或选择「编排智能体」自动分派。`,
        intent: 'scope', intentLabel: '能力边界', confidence: 0.8, citations: [], followups: [], actions: [],
        data: effectiveCode ? { code: effectiveCode } : {},
        steps: [{ agent: selected, key: 'scope', label: '能力边界', tool: 'agent.scope', detail: `「${w.name}」不处理「${res.intentLabel || res.intent}」类问题；建议转交「${targetName}」`, status: 'warn' }],
        toolsUsed: ['agent.scope'], mode: 'workflow', engine: 'local', agent: selected, elapsed: 0,
      };
    }
  }

  const worker = selected || workerForIntent(res.intent);
  const workerName = agentOf(worker).name;
  const steps = selected ? [] : [{ agent: 'orchestrator', key: 'plan', label: '任务规划', tool: 'orchestrator', detail: `工作流模式：分派给「${workerName}」`, status: 'done' }];
  for (const s of res.steps || []) steps.push({ ...s, agent: worker });

  if (wantsAction) {
    if (res.intent === 'other') answer = '';
    if (session) {
      const subject = `智能体转人工：${q.replace(/\s+/g, ' ').slice(0, 24)}`;
      const exec = TOOLS.ticket_create.handler({ db, session, dryRun, question: q, args: { subject, description: q, type: 'ai_handoff' } });
      if (exec.pendingAction) {
        actions.push(exec.pendingAction);
        steps.push({ agent: 'service', key: 'action', label: '准备客服工单', tool: 'ticket_create', detail: '已生成待确认动作，用户确认后才提交', status: 'done' });
        answer = (answer ? answer + '\n\n' : '') + `我已准备好一张客服工单（主题：${subject}）。点击下方「确认提交工单」后才会正式提交，取消不会产生记录。`;
        if (res.intent === 'other') { res.intent = 'action'; res.intentLabel = '转人工'; }
      }
    } else {
      steps.push({ agent: 'service', key: 'action', label: '缺少会话', tool: 'ticket_create', detail: '没有会话上下文，无法生成待确认工单', status: 'warn' });
      answer = (answer ? answer + '\n\n' : '') + '当前没有可用会话，无法生成待确认工单；请刷新页面后重试。';
      if (res.intent === 'other') { res.intent = 'action'; res.intentLabel = '转人工'; }
    }
  }
  if (effectiveCode) res.data = Object.assign({}, res.data || {}, { code: effectiveCode });
  const toolsUsed = [...new Set(steps.map((s) => s.tool).filter((t) => t && t !== 'orchestrator' && t !== 'llm'))];
  return {
    ...res, answer, steps, actions, toolsUsed,
    mode: 'workflow', engine: 'local', agent: selected || 'orchestrator',
    confidence: res.confidence, elapsed: 0,
  };
}

/* ---------------- 护栏 ---------------- */
function checkGuardrails(answer, citations, intent, isLLM) {
  const cfg = AGENTS_CONFIG.guardrails || {};
  const checks = [];
  const text = String(answer || '');
  let ok = true;
  // 本地边界拒答本身允许提到边界词，因此禁用词检查只作用于大模型输出
  if (isLLM) {
    const hit = (cfg.forbidden || []).filter((w) => text.includes(w));
    checks.push({ name: '禁用表述', passed: hit.length === 0, detail: hit.length ? `命中：${hit.join('、')}` : '通过' });
    if (hit.length) ok = false;
  } else {
    checks.push({ name: '禁用表述', passed: true, detail: '本地工作流已通过边界分支' });
  }
  const max = cfg.maxAnswerChars || 1500;
  const lenOk = text.length <= max;
  checks.push({ name: '长度限制', passed: lenOk, detail: `${text.length}/${max}` });
  if (!lenOk && isLLM) ok = false;
  if (cfg.requireCitationForFacts && isLLM) {
    const exempt = ['boundary', 'about', 'other', 'content'];
    const need = !exempt.includes(intent);
    const has = Array.isArray(citations) && citations.length > 0;
    const passed = !need || has;
    checks.push({ name: '事实引用', passed, detail: need ? (has ? `${citations.length} 条引用` : '缺少引用') : '非事实类问题' });
    if (!passed) ok = false;
  }
  return { ok, checks };
}

/* ---------------- 会话与运行记录 ---------------- */
function getSession(db, { sessionId, userId, persist }) {
  ensureArrays(db);
  let s = null;
  if (sessionId) {
    const old = db.agentSessions.find((x) => x.id === sessionId);
    // 只允许本人会话；匿名会话首次携带用户身份时可认领；不能接管他人会话
    if (old && (!old.userId || (userId && old.userId === userId))) {
      s = old;
      if (!s.userId && userId) s.userId = userId;
    }
  }
  if (!s) {
    s = { id: newId('AS'), userId: userId || null, title: '', code: null, messages: [], turns: 0, createdAt: nowIso(), updatedAt: nowIso(), lastRunId: null };
    if (persist) {
      db.agentSessions.push(s);
      if (db.agentSessions.length > 200) db.agentSessions.splice(0, db.agentSessions.length - 200);
    }
  }
  return s;
}

function recordRun(db, run) {
  ensureArrays(db);
  db.agentRuns.push(run);
  if (db.agentRuns.length > 300) db.agentRuns.splice(0, db.agentRuns.length - 300);
}

function listSessions(db, { userId, isAdmin, limit = 20 }) {
  ensureArrays(db);
  let list = db.agentSessions.slice();
  if (!isAdmin) list = list.filter((s) => s.userId === userId);
  return list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, Math.min(100, Number(limit) || 20)).map((s) => ({
    id: s.id, userId: s.userId, title: s.title, code: s.code, turns: s.turns || 0, createdAt: s.createdAt, updatedAt: s.updatedAt, lastRunId: s.lastRunId, messageCount: (s.messages || []).length,
  }));
}

function listRuns(db, { limit = 50 } = {}) {
  ensureArrays(db);
  return db.agentRuns.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, Math.min(200, Number(limit) || 50));
}

/* ---------------- 写操作确认 ---------------- */
function actionError(message, status) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function resolveAction(db, actionId, { sessionId, approve }) {
  ensureArrays(db);
  const action = db.agentActions.find((a) => a.id === actionId);
  if (!action) throw actionError('动作不存在', 404);
  if (action.status !== 'pending') throw actionError('该动作已经处理过', 409);
  if (!sessionId || action.sessionId !== sessionId) throw actionError('无权处理该动作：会话不匹配', 403);
  const now = nowIso();
  if (!approve) {
    action.status = 'rejected';
    action.resolvedAt = now;
    store.audit({ actorId: null, sessionId, action: 'agent.action.reject', objectType: 'agentAction', objectId: action.id, before: null, after: { tool: action.tool } });
    store.save();
    return { action, message: '已取消该动作' };
  }
  const args = action.args || {};
  let orderId = args.orderId || '';
  if (orderId) {
    const o = db.orders.find((x) => x.id === orderId || x.no === orderId);
    if (!o) throw actionError('关联订单不存在', 404);
    orderId = o.id;
  }
  const ticket = store.createTicket({ userId: null, orderId, type: args.type || 'ai_handoff', subject: args.subject || '智能体客服工单', description: args.description || '' });
  action.status = 'done';
  action.resolvedAt = now;
  action.result = { ticketId: ticket.id, ticket };
  store.audit({ actorId: null, sessionId, action: 'agent.action.confirm', objectType: 'agentAction', objectId: action.id, before: null, after: { tool: action.tool, ticketId: ticket.id } });
  store.save();
  return { action, ticket, message: '工单已提交，客服会尽快处理' };
}

/* ---------------- 评测 ---------------- */
async function evaluate(db, opts = {}) {
  ensureArrays(db);
  const results = [];
  for (const c of EVAL_CASES) {
    let res = null;
    let err = null;
    const t0 = Date.now();
    try {
      res = await runTask(db, { question: c.question, code: c.code || null, dryRun: true, persist: false, skipSave: true, forceLocal: !!opts.forceLocal });
    } catch (e) { err = e.message; }
    const answer = res ? String(res.answer || '') : '';
    const checks = [];
    if (c.expect.intent) checks.push({ name: '意图', passed: res && (res.intent === c.expect.intent || res.intentLabel === c.expect.intent), detail: res ? `${res.intent}/${res.intentLabel}` : '无结果' });
    for (const phrase of c.expect.mustInclude || []) checks.push({ name: `包含「${phrase}」`, passed: answer.includes(phrase) });
    if (c.expect.minCitations !== undefined) checks.push({ name: '引用数量', passed: !!(res && (res.citations || []).length >= c.expect.minCitations), detail: res ? `${(res.citations || []).length}/${c.expect.minCitations}` : '无结果' });
    if (c.expect.requiresPendingAction) checks.push({ name: '待确认动作', passed: !!(res && (res.actions || []).some((a) => a.status === 'pending')), detail: res ? `${(res.actions || []).length} 个动作` : '无结果' });
    results.push({
      id: c.id, name: c.name, passed: checks.every((x) => x.passed), checks,
      intent: res && res.intent, intentLabel: res && res.intentLabel, mode: res && res.mode, engine: res && res.engine,
      latencyMs: Date.now() - t0, answer: answer.slice(0, 500), actions: res && res.actions ? res.actions.map((a) => ({ id: a.id, status: a.status, summary: a.summary })) : [],
      error: err,
    });
  }
  const passed = results.filter((r) => r.passed).length;
  const report = {
    id: newId('AE'), at: nowIso(), engine: (!opts.forceLocal && db.settings.llm.enabled && db.settings.llm.apiKey) ? 'llm' : 'local',
    model: db.settings.llm.model || null, total: results.length, passed, passRate: results.length ? Math.round(passed / results.length * 1000) / 10 : 0,
    avgLatencyMs: results.length ? Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / results.length) : 0,
    results,
  };
  db.agentEvals.push({
    id: report.id, at: report.at, engine: report.engine, model: report.model, total: report.total, passed: report.passed, passRate: report.passRate, avgLatencyMs: report.avgLatencyMs,
    results: report.results.map((r) => ({ id: r.id, name: r.name, passed: r.passed, checks: r.checks, intent: r.intent, mode: r.mode, engine: r.engine, latencyMs: r.latencyMs, error: r.error || null })),
  });
  if (db.agentEvals.length > 30) db.agentEvals.splice(0, db.agentEvals.length - 30);
  if (!opts.skipSave) store.save();
  return report;
}

/* ---------------- 主入口 ---------------- */
async function runTask(db, { question, code, sessionId, actor, dryRun = false, persist = true, agentId, skipSave = false, forceLocal = false }) {
  ensureArrays(db);
  const q = String(question || '').trim();
  if (!q) throw new Error('问题不能为空');
  const t0 = Date.now();
  const session = getSession(db, { sessionId, userId: actor && actor.id, persist: persist && !dryRun });
  const history = (session.messages || []).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-(AGENTS_CONFIG.engine.maxHistoryTurns || 8) * 2);
  let effectiveCode = code || (session && session.code) || null;
  const extracted = legacy.extractCode(q, db, null);
  if (extracted) effectiveCode = extracted;

  const llmReady = !!(db.settings.llm.enabled && db.settings.llm.apiKey);
  let result = null;
  let fallbackReason = null;
  if (llmReady && !forceLocal) {
    try {
      result = await runLlmAgent(db, { agentId: agentId || 'orchestrator', question: q, code: effectiveCode, history, session, actor, dryRun });
      result.engine = 'llm';
      result.mode = 'agent';
      result.model = db.settings.llm.model;
    } catch (e) {
      fallbackReason = e.message;
    }
  }
  if (!result) {
    result = localWorkflow(db, { question: q, code: effectiveCode, session, actor, dryRun, agentId });
    if (fallbackReason) result.steps = [{ agent: agentId || 'orchestrator', key: 'fallback', label: '大模型不可用', tool: 'orchestrator', detail: `${fallbackReason}，已回退本地工作流`, status: 'warn' }, ...(result.steps || [])];
  }
  const guard = checkGuardrails(result.answer, result.citations, result.intent, result.engine === 'llm');
  if (result.engine === 'llm' && !guard.ok) {
    const local = localWorkflow(db, { question: q, code: effectiveCode, session, actor, dryRun, agentId });
    local.steps = [{ agent: agentId || 'orchestrator', key: 'guardrail', label: '护栏拦截', tool: 'orchestrator', detail: `模型输出未通过：${guard.checks.filter((c) => !c.passed).map((c) => c.name).join('、')}，回退本地工作流`, status: 'warn' }, ...(local.steps || [])];
    local.engine = 'local'; local.mode = 'workflow'; local.fallbackReason = 'guardrail';
    result = local;
    result.guardrails = checkGuardrails(result.answer, result.citations, result.intent, false);
  } else {
    result.guardrails = guard;
  }
  const runId = newId('AR');
  result.runId = runId;
  result.question = q;
  result.sessionId = session ? session.id : null;
  result.elapsed = Date.now() - t0;
  result.modeLabel = modeLabel(result.mode);
  const stepTools = (result.steps || []).map((s) => s.tool).filter((t) => t && t !== 'orchestrator' && t !== 'llm');
  result.toolsUsed = [...new Set([...(result.toolsUsed || []), ...stepTools])];
  if (effectiveCode) result.data = Object.assign({}, result.data || {}, { code: effectiveCode });
  result.agent = result.agent || 'orchestrator';

  const runRecord = {
    id: runId, sessionId: result.sessionId, userId: actor ? actor.id : null, question: q, agent: result.agent || 'orchestrator',
    intent: result.intent, intentLabel: result.intentLabel, mode: result.mode, engine: result.engine, model: result.model || null,
    toolsUsed: result.toolsUsed, steps: result.steps || [], citations: result.citations || [], confidence: result.confidence,
    actions: (result.actions || []).map((a) => ({ id: a.id, status: a.status, summary: a.summary })),
    guardrails: result.guardrails, elapsed: result.elapsed, usage: result.usage || null, at: nowIso(), dryRun: !!dryRun,
  };
  if (persist && !dryRun) {
    recordRun(db, runRecord);
    if (session) {
      session.messages = (session.messages || []).concat([
        { role: 'user', content: q, at: nowIso() },
        { role: 'assistant', content: String(result.answer || '').slice(0, 2000), at: nowIso(), runId, engine: result.engine, mode: result.mode, intent: result.intent },
      ]).slice(-40);
      session.code = (result.data && result.data.code) || effectiveCode || session.code || null;
      session.title = session.title || q.slice(0, 40);
      session.turns = (session.turns || 0) + 1;
      session.lastRunId = runId;
      session.updatedAt = nowIso();
    }
    if (!skipSave) store.save();
  }
  return result;
}

/* ---------------- 平台信息 / 查询 ---------------- */
function platformInfo(db) {
  ensureArrays(db);
  const llmEnabled = !!(db.settings.llm.enabled && db.settings.llm.apiKey);
  return {
    platform: AGENTS_CONFIG.platform, version: AGENTS_CONFIG.version,
    runtime: {
      mode: llmEnabled ? 'agent' : 'workflow', modeLabel: llmEnabled ? 'Agent 模式（模型自主规划并调用工具）' : '工作流模式（内置确定性引擎）',
      llmEnabled, model: db.settings.llm.model, baseUrl: llmEnabled ? db.settings.llm.baseUrl : '',
      maxSteps: AGENTS_CONFIG.engine.maxSteps, maxHistoryTurns: AGENTS_CONFIG.engine.maxHistoryTurns,
      localFallback: true,
    },
    agents: AGENTS_CONFIG.agents.map((a) => ({ id: a.id, name: a.name, role: a.role, description: a.description, tools: a.tools, maxSteps: a.maxSteps, isOrchestrator: a.id === 'orchestrator' })),
    tools: Object.entries(TOOLS).map(([name, def]) => ({ name, label: def.label, description: def.description, readOnly: !!def.readOnly, parameters: def.parameters })),
    guardrails: AGENTS_CONFIG.guardrails,
    stats: {
      sessions: (db.agentSessions || []).length, runs: (db.agentRuns || []).length, pendingActions: (db.agentActions || []).filter((a) => a.status === 'pending').length,
      evaluations: (db.agentEvals || []).length, lastEvaluation: (db.agentEvals || [])[(db.agentEvals || []).length - 1] || null,
    },
  };
}

module.exports = {
  AGENTS_CONFIG, TOOLS, runTask, evaluate, resolveAction, listSessions, listRuns, platformInfo,
  getSession, actionError, checkGuardrails, localWorkflow,
};
