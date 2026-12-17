#!/usr/bin/env node
/**
 * 平台冒烟测试：在进程内启动使用临时状态文件的 server，跑通智能体核心闭环。
 * 运行：cd platform && npm test
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'tianyuan-agent-'));
const STATE = path.join(tmpDir, 'state.json');
process.env.AGENT_STATE_FILE = STATE;
process.env.LLM_ENABLED = 'false';
const { start } = require('../server.js');

let server = null;
let BASE = '';

async function post(pathname, body) {
  return fetch(BASE + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
}
function state() { return JSON.parse(readFileSync(STATE, 'utf8')); }

async function main() {
  server = start({ port: 0, host: '127.0.0.1' });
  await new Promise((resolve, reject) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
    server.once('error', reject);
  });
  BASE = `http://127.0.0.1:${server.address().port}`;

  const platform = await (await fetch(BASE + '/api/agent/platform')).json();
  assert.equal(platform.agents.length, 6);
  assert.equal(platform.tools.length, 14);
  assert.equal(platform.runtime.mode, 'workflow', '未配置大模型时必须如实标记 workflow');
  assert.equal(platform.tools.find((t) => t.name === 'ticket_create').readOnly, false);
  console.log('PASS platform registry: 6 智能体 / 14 工具 / workflow 模式');

  const demo = await (await fetch(BASE + '/api/agent/demo')).json();
  assert.ok(demo.batches.length >= 3);
  const kb = await (await fetch(BASE + '/api/agent/kb')).json();
  assert.equal(kb.items.length, 14);
  console.log('PASS demo data + 14 条知识库');

  let r = await post('/api/agent/ask', { question: '这箱梨打过几次药', code: 'TY-2026-0912-DS' });
  let j = await r.json();
  assert.equal(r.status, 200);
  assert.equal(j.intent, 'pesticide');
  assert.equal(j.mode, 'workflow');
  assert.ok(j.citations.length >= 1);
  assert.ok(j.steps.some((s) => s.agent === 'trace'));
  assert.equal(j.agent, 'orchestrator');
  const sid = j.sessionId;
  assert.ok(sid);
  console.log(`PASS 本地工作流问答：intent=${j.intent} mode=${j.mode} citations=${j.citations.length}`);

  // 独立智能体入口：专业智能体只在自己的职责范围内回答
  r = await post('/api/agent/ask', { question: '检测报告里农残合格吗', code: 'TY-2026-0912-DS', agentId: 'quality' });
  j = await r.json();
  assert.equal(r.status, 200);
  assert.equal(j.agent, 'quality');
  assert.ok(j.steps.some((s) => s.agent === 'quality'));
  assert.equal(j.steps.some((s) => s.agent === 'orchestrator'), false);
  assert.match(j.answer, /检测报告/);
  console.log('PASS 独立入口：质检智能体直接处理检测报告问题');

  r = await post('/api/agent/ask', { question: '检测报告里农残合格吗', code: 'TY-2026-0912-DS', agentId: 'trace' });
  j = await r.json();
  assert.equal(j.agent, 'trace');
  assert.equal(j.intent, 'scope');
  assert.match(j.answer, /更适合交给/);
  assert.equal(j.citations.length, 0);
  assert.equal(j.steps[0].status, 'warn');
  console.log('PASS 独立入口职责边界：溯源智能体拒绝检测报告问题并建议切换');

  r = await post('/api/agent/ask', { question: '帮我转人工，我要投诉', agentId: 'service' });
  j = await r.json();
  assert.equal(j.agent, 'service');
  assert.ok((j.actions || []).some((a) => a.status === 'pending'));
  console.log('PASS 独立入口：客服智能体处理转人工并生成待确认工单');

  r = await post('/api/agent/ask', { question: '你好', agentId: 'unknown' });
  assert.equal(r.status, 400);
  console.log('PASS 未知智能体 ID 返回 400');

  r = await post('/api/agent/ask', { question: '那检测报告里农残合格吗', sessionId: sid });
  j = await r.json();
  assert.equal(j.intent, 'test');
  assert.equal(j.data.code, 'TY-2026-0912-DS');
  console.log('PASS 多轮会话记忆：追问沿用批次');

  r = await post('/api/agent/ask', { question: '帮我转人工，我要投诉', sessionId: sid });
  j = await r.json();
  const action = (j.actions || [])[0];
  assert.equal(j.intent, 'action');
  assert.equal(action.status, 'pending');
  const beforeTickets = state().supportTickets.length;

  const wrong = await post('/api/agent/actions/' + action.id + '/confirm', { sessionId: 'not-my-session' });
  assert.equal(wrong.status, 403);
  const confirm = await post('/api/agent/actions/' + action.id + '/confirm', { sessionId: sid });
  const confirmed = await confirm.json();
  assert.equal(confirm.status, 200, JSON.stringify(confirmed));
  assert.equal(confirmed.action.status, 'done');
  assert.ok(confirmed.ticket.id);
  assert.equal(state().supportTickets.length, beforeTickets + 1);
  console.log('PASS 动作审批：pending → 会话匹配确认 → 工单写入；错误会话被拒绝');

  r = await post('/api/agent/ask', { question: '帮我转人工，我要投诉', sessionId: sid });
  j = await r.json();
  const action2 = (j.actions || [])[0];
  const reject = await post('/api/agent/actions/' + action2.id + '/reject', { sessionId: sid });
  assert.equal(reject.status, 200);
  assert.equal(state().supportTickets.length, beforeTickets + 1);
  console.log('PASS 取消动作不创建工单');

  r = await post('/api/agent/evaluate', {});
  j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.total, 9);
  assert.equal(j.passRate, 100);
  console.log(`PASS 内置评测：${j.passed}/${j.total}，通过率 ${j.passRate}%`);

  const runs = await (await fetch(BASE + '/api/agent/runs')).json();
  assert.ok(runs.items.length >= 4);
  assert.ok(runs.items.every((x) => typeof x.stepCount === 'number'));
  console.log('PASS 运行记录可查询');

  const redirect = await fetch(BASE + '/', { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/agent.html');
  const html = await (await fetch(BASE + '/agent.html')).text();
  assert.ok(html.includes('智能体工作台') && html.includes('/assets/platform.css'));
  assert.equal((await fetch(BASE + '/admin.html')).status, 404);
  assert.equal((await fetch(BASE + '/api/orders')).status, 404);
  console.log('PASS 平台入口可用；旧后台与旧商城 API 已移除');

  console.log('\n全部冒烟测试通过。');
}

main().catch((e) => {
  console.error('FAIL', e.message);
  process.exitCode = 1;
}).finally(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  try { rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
});
