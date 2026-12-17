/**
 * 运行内置智能体评测集（本地直接调用平台运行时，不依赖 HTTP 服务）。
 * 用法：cd platform && npm run evaluate:agent
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const store = require('../lib/store');
const platform = require('../lib/agent-platform');

const db = await store.load();
const report = await platform.evaluate(db, { skipSave: false });
const failed = report.results.filter((r) => !r.passed).map((r) => ({
  id: r.id,
  name: r.name,
  intent: r.intent,
  failedChecks: (r.checks || []).filter((c) => !c.passed).map((c) => c.name),
  error: r.error || null,
}));
console.log(JSON.stringify({
  id: report.id,
  at: report.at,
  engine: report.engine,
  model: report.model,
  total: report.total,
  passed: report.passed,
  passRate: report.passRate,
  avgLatencyMs: report.avgLatencyMs,
  failed,
  results: report.results.map((r) => ({ id: r.id, name: r.name, passed: r.passed, intent: r.intent, mode: r.mode })),
}, null, 2));
