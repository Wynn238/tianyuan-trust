'use strict';
/**
 * 轻量 JSON 持久化：只保留智能体平台需要的业务数据（用于工具查询）、会话、运行、评测与动作。
 * 不引入数据库或账号依赖；首次启动用 data/dataset.json 初始化演示数据。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const DATASET_PATH = path.join(__dirname, '..', 'data', 'dataset.json');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_PATH = process.env.AGENT_STATE_FILE ? path.resolve(process.env.AGENT_STATE_FILE) : path.join(DATA_DIR, 'platform.json');
const ARRAYS = [
  'farmers', 'products', 'batches', 'records', 'tests', 'shipments', 'orders', 'alerts', 'kb',
  'agentSessions', 'agentRuns', 'agentActions', 'agentEvals', 'supportTickets', 'agentAudit',
];
const DEFAULT_LLM = {
  enabled: false,
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  apiKey: '',
  temperature: 0.2,
};

let db = null;

function normalize(state) {
  const out = state && typeof state === 'object' ? state : {};
  for (const name of ARRAYS) if (!Array.isArray(out[name])) out[name] = [];
  if (!out.breakdown || typeof out.breakdown !== 'object') out.breakdown = {};
  if (!out.settings || typeof out.settings !== 'object') out.settings = {};
  out.settings.llm = { ...DEFAULT_LLM, ...(out.settings.llm || {}) };
  if (!out.counters || typeof out.counters !== 'object') out.counters = {};
  return out;
}

function load() {
  if (db) return db;
  if (fs.existsSync(STATE_PATH)) {
    try {
      db = normalize(JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')));
      return db;
    } catch (e) {
      throw new Error(`状态文件无法解析：${STATE_PATH}（${e.message}）`);
    }
  }
  const full = JSON.parse(fs.readFileSync(DATASET_PATH, 'utf8'));
  const picked = {};
  for (const name of ARRAYS) picked[name] = Array.isArray(full[name]) ? full[name] : [];
  picked.breakdown = full.breakdown || {};
  picked.settings = { llm: { ...DEFAULT_LLM } };
  picked.counters = {};
  db = normalize(picked);
  save();
  return db;
}

function save() {
  if (!db) throw new Error('数据尚未加载');
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  // LLM_API_KEY 只通过环境变量注入内存，永不写入状态文件
  const payload = JSON.parse(JSON.stringify(db));
  if (payload && payload.settings && payload.settings.llm) payload.settings.llm.apiKey = '';
  const tmp = `${STATE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_PATH);
}

function newId(prefix) {
  return prefix + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

function createTicket({ userId = null, orderId = '', type = 'ai_handoff', subject = '', description = '' } = {}) {
  if (!db) load();
  const now = new Date().toISOString();
  const ticket = {
    id: newId('T'), userId: userId || null, orderId: orderId || '', type: type || 'other',
    subject: String(subject || '').slice(0, 120), description: String(description || '').slice(0, 1500),
    status: 'open', priority: 'normal', resolution: null, handlerId: null, createdAt: now, updatedAt: now,
  };
  db.supportTickets.push(ticket);
  if (db.supportTickets.length > 100) db.supportTickets.splice(0, db.supportTickets.length - 100);
  return ticket;
}

function audit({ actorId = null, sessionId = null, action = '', objectType = null, objectId = null, before = null, after = null } = {}) {
  if (!db) load();
  const entry = {
    id: newId('AL'), at: new Date().toISOString(), actorId, sessionId, action,
    objectType, objectId, before, after,
  };
  db.agentAudit.push(entry);
  if (db.agentAudit.length > 500) db.agentAudit.splice(0, db.agentAudit.length - 500);
  return entry;
}

module.exports = { load, save, createTicket, audit, STATE_PATH, ARRAYS };
