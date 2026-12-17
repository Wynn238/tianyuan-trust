/* 田源可信智能体平台 · 聚焦版工作台（原生 JS，无外部依赖） */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const STORAGE_KEY = 'ty_agent_session_v3';
  const VIEW_META = {
    workbench: { title: '智能体工作台', sub: '输入一个任务，交给编排智能体拆解并调用工具完成。' },
    platform: { title: '智能体与工具', sub: '查看平台注册的智能体、提示词角色与工具权限。' },
    eval: { title: '评测与运行', sub: '用内置用例和运行轨迹检验智能体是否可靠。' },
    kb: { title: '知识库', sub: '平台规则、口径与业务边界，供工具检索与引用。' },
  };
  const AGENT_LABEL = {
    orchestrator: '编排智能体', trace: '溯源智能体', quality: '质检智能体', cold: '冷链智能体', content: '内容智能体', service: '客服智能体',
  };
  const EXAMPLE_QUESTIONS = [
    { q: '这箱梨打过几次药', code: 'TY-2026-0912-DS', tag: '溯源 · 用药', agent: 'trace' },
    { q: '检测报告里农残合格吗', code: 'TY-2026-0912-DS', tag: '质检 · 检测', agent: 'quality' },
    { q: '冷链温度正常吗', code: 'TY-2026-0912-DS', tag: '冷链 · 温度', agent: 'cold' },
    { q: '帮我转人工，我要投诉', code: '', tag: '客服 · 待确认动作', agent: 'service' },
    { q: '帮我给这个批次写一条朋友圈文案', code: 'TY-2026-0912-DS', tag: '内容 · 文案', agent: 'content' },
    { q: '坏了怎么赔', code: '', tag: '客服 · 赔付规则', agent: 'service' },
  ];
  const AGENT_PLACEHOLDER = {
    orchestrator: '输入任务，例如：这箱梨打过几次药，检测合格吗？',
    trace: '问溯源智能体，例如：这箱梨打过几次药？',
    quality: '问质检智能体，例如：检测报告里农残合格吗？',
    cold: '问冷链智能体，例如：冷链温度正常吗？',
    content: '问内容智能体，例如：帮我写一条朋友圈文案',
    service: '问客服智能体，例如：帮我转人工，我要投诉',
  };

  const state = {
    platform: null,
    agentId: 'orchestrator',
    kb: [],
    batches: [],
    sessionId: '',
    turns: 0,
    view: 'workbench',
    asking: false,
    currentTitle: '',
    currentMode: 'workflow',
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function icon(name, cls = '') {
    return `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }
  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function fmtMs(ms) {
    const n = Number(ms) || 0;
    return n >= 1000 ? (n / 1000).toFixed(1) + ' s' : n + ' ms';
  }
  function toast(message, isError = false) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast is-show' + (isError ? ' is-error' : '');
    window.clearTimeout(toast._timer);
    toast._timer = window.setTimeout(() => { el.className = 'toast'; }, 3600);
  }
  function readSessionId() {
    try { return window.localStorage.getItem(STORAGE_KEY + ':' + state.agentId) || ''; } catch (e) { return ''; }
  }
  function writeSessionId(id) {
    state.sessionId = id || '';
    try {
      const key = STORAGE_KEY + ':' + state.agentId;
      id ? window.localStorage.setItem(key, id) : window.localStorage.removeItem(key);
    } catch (e) { /* ignore */ }
  }
  function nodeFrom(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html).trim();
    return t.content.firstElementChild;
  }
  function scrollChat() {
    const log = $('#chatLog');
    if (log) log.scrollTop = log.scrollHeight;
  }

  async function api(path, { method = 'GET', body } = {}) {
    const opt = { method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(path, opt); } catch (e) { throw new Error('无法连接平台服务，请确认本地服务已启动'); }
    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('json')) { try { data = await res.json(); } catch (e) { data = null; } } else { try { data = await res.text(); } catch (e) { data = null; } }
    if (!res.ok) throw new Error((data && data.error && data.error.message) || `请求失败（${res.status}）`);
    return data;
  }

  /* ---------------- 导航与视图 ---------------- */
  function switchView(name) {
    if (!VIEW_META[name]) return;
    state.view = name;
    $$('.nav-item').forEach((b) => b.classList.toggle('is-active', b.dataset.view === name));
    $$('[data-view-panel]').forEach((p) => p.classList.toggle('is-active', p.dataset.viewPanel === name));
    $('#viewTitle').textContent = VIEW_META[name].title;
    $('#viewSub').textContent = VIEW_META[name].sub;
    closeSidebar();
    if (name === 'eval') loadRuns();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function openSidebar() { $('#sidebar').classList.add('is-open'); const s = $('#sidebarScrim'); if (s) s.classList.add('is-open'); }
  function closeSidebar() { $('#sidebar').classList.remove('is-open'); const s = $('#sidebarScrim'); if (s) s.classList.remove('is-open'); }

  function bindNav() {
    $$('.nav-item').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    $('#menuBtn').addEventListener('click', openSidebar);
    const scrim = $('#sidebarScrim');
    if (scrim) scrim.addEventListener('click', closeSidebar);
  }

  /* ---------------- 运行时 ---------------- */
  function renderRuntime(p) {
    const r = p.runtime || {};
    state.currentMode = r.mode || 'workflow';
    const isAgent = state.currentMode === 'agent';
    const top = $('#topMode');
    if (top) top.innerHTML = `<span class="status-dot ${isAgent ? '' : 'is-workflow'}"></span><span>${isAgent ? 'Agent 模式' : '工作流模式'} · ${esc(isAgent ? (r.model || '模型') : '本地引擎')}</span>`;
    const side = $('#sideMode');
    if (side) side.textContent = isAgent ? 'Agent 模式' : '工作流模式';
    const dot = $('#sideDot');
    if (dot) dot.className = 'status-dot ' + (isAgent ? '' : 'is-workflow');
    const model = $('#sideModel');
    if (model) model.textContent = isAgent ? (r.model || '') : '未配置大模型 · 确定性兜底';
  }

  async function loadPlatform() {
    try {
      const p = await api('/api/agent/platform');
      state.platform = p;
      renderRuntime(p);
      renderPlatform(p);
      if (p.stats && p.stats.lastEvaluation) renderEvaluation(p.stats.lastEvaluation);
    } catch (e) {
      toast(e.message || '平台信息加载失败', true);
      $('#agentGrid').innerHTML = `<p class="empty-note">平台信息加载失败：${esc(e.message || '')}</p>`;
    }
  }

  function renderPlatform(p) {
    const statsHost = $('#platformStats');
    if (statsHost) {
      const last = p.stats && p.stats.lastEvaluation;
      statsHost.innerHTML = `
        <div class="stat-card"><p class="stat-label">Agents</p><p class="stat-value">${p.agents.length}<small>个智能体</small></p><p class="stat-note">1 个编排者 + ${Math.max(0, p.agents.length - 1)} 个专业子智能体</p></div>
        <div class="stat-card"><p class="stat-label">Tools</p><p class="stat-value">${p.tools.length}<small>个工具</small></p><p class="stat-note">${p.tools.filter((t) => t.readOnly).length} 个只读 · ${p.tools.filter((t) => !t.readOnly).length} 个写操作/委派</p></div>
        <div class="stat-card"><p class="stat-label">Runs</p><p class="stat-value">${p.stats.runs || 0}<small>次运行</small></p><p class="stat-note">${p.stats.sessions || 0} 个会话 · ${p.stats.pendingActions || 0} 个待确认动作</p></div>
        <div class="stat-card"><p class="stat-label">Evaluation</p><p class="stat-value">${last ? last.passRate + '<small>% 通过</small>' : '—'}</p><p class="stat-note">${last ? last.passed + '/' + last.total + ' 条 · 最近评测 ' + fmtDate(last.at) : '还没有评测记录'}</p></div>`;
    }
    const agentHost = $('#agentGrid');
    if (agentHost) {
      agentHost.innerHTML = p.agents.map((a) => `
        <article class="agent-card ${a.isOrchestrator ? 'is-orchestrator' : ''}">
          <div class="agent-card-head">
            <div class="agent-name">${esc(a.name)}<span class="agent-id">${esc(a.id)}</span></div>
            <span class="micro-tag">${a.isOrchestrator ? '编排者' : '子智能体'}</span>
          </div>
          <p class="agent-desc">${esc(a.description || '')}</p>
          <div class="chip-row">${(a.tools || []).map((t) => `<span class="tool-chip ${t === 'ticket_create' || t === 'delegate' ? 'is-write' : ''}">${esc(t)}</span>`).join('')}</div>
          <div class="agent-meta"><span>角色 · ${esc(a.role)}</span><span>最多 ${a.maxSteps} 步</span></div>
          <button class="agent-enter" type="button" data-agent-enter="${esc(a.id)}"><span>与它对话</span>${icon('chevron')}</button>
        </article>`).join('');
      const count = $('#agentCount');
      if (count) count.textContent = `${p.agents.length} 个`;
    }
    const toolHost = $('#toolTable');
    if (toolHost) {
      toolHost.innerHTML = p.tools.map((t) => `
        <div class="tool-row">
          <div><span class="tool-name">${esc(t.name)}</span><span class="tool-label">${esc(t.label || '')}</span></div>
          <p class="tool-desc">${esc(t.description || '')}</p>
          <span class="tool-kind ${t.readOnly ? '' : 'is-write'}">${t.readOnly ? '只读' : (t.name === 'delegate' ? '委派' : '写操作 · 需确认')}</span>
        </div>`).join('');
      const count = $('#toolCount');
      if (count) count.textContent = `${p.tools.length} 个`;
    }
    renderAgentTabs(p);
  }

  /* ---------------- 智能体独立入口 ---------------- */
  function renderAgentTabs(p) {
    const host = $('#agentTabs');
    if (!host || !p) return;
    host.innerHTML = p.agents.map((a) => `<button class="agent-tab ${a.id === state.agentId ? 'is-active' : ''}" type="button" role="tab" aria-selected="${a.id === state.agentId}" data-agent-tab="${esc(a.id)}">${esc(a.name)}<small>${esc(a.role)}</small></button>`).join('');
    const cur = p.agents.find((a) => a.id === state.agentId) || p.agents[0];
    const label = $('#activeAgentLabel');
    if (label && cur) label.textContent = '当前：' + cur.name;
  }
  function updateComposerForAgent() {
    const input = $('#questionInput');
    if (input) input.placeholder = AGENT_PLACEHOLDER[state.agentId] || AGENT_PLACEHOLDER.orchestrator;
  }
  function selectAgent(id) {
    if (!state.platform || !state.platform.agents.some((a) => a.id === id)) return;
    if (state.asking) { toast('任务执行中，请稍候再切换智能体'); return; }
    if (state.agentId === id) { switchView('workbench'); return; }
    state.agentId = id;
    state.sessionId = readSessionId();
    state.turns = 0;
    resetChat();
    renderAgentTabs(state.platform);
    renderExamples();
    updateComposerForAgent();
    const a = state.platform.agents.find((x) => x.id === id);
    $('#chatTitle').textContent = id === 'orchestrator' ? '新会话 · 编排智能体' : '与「' + a.name + '」对话';
    if (state.sessionId) $('#sessionBadge').textContent = '已恢复该智能体会话 · 继续追问';
    toast('已切换到「' + a.name + '」，各自使用独立会话');
  }

  /* ---------------- 批次与示例 ---------------- */
  async function loadDemo() {
    try {
      const d = await api('/api/agent/demo');
      state.batches = d.batches || [];
    } catch (e) {
      state.batches = [];
      toast(e.message || '演示数据加载失败', true);
    }
    const sel = $('#batchSelect');
    if (sel) {
      sel.innerHTML = '<option value="">自动判断（或先追问批次）</option>' + state.batches.map((b) => `<option value="${esc(b.code)}">${esc(b.code)} · ${esc(String(b.product || '').split(' · ')[0])}</option>`).join('');
    }
    renderExamples();
    updateBatchHint();
  }
  function renderExamples() {
    const host = $('#exampleList');
    if (!host) return;
    const list = state.agentId === 'orchestrator' ? EXAMPLE_QUESTIONS.slice(0, 4) : EXAMPLE_QUESTIONS.filter((x) => x.agent === state.agentId);
    host.innerHTML = list.map((x) => `<button class="example-item" type="button" data-example="${EXAMPLE_QUESTIONS.indexOf(x)}"><span>${esc(x.q)}</span>${icon('chevron')}</button>`).join('');
    const copy = $('#exampleCopy');
    if (copy) {
      const cur = state.platform && state.platform.agents.find((a) => a.id === state.agentId);
      copy.textContent = state.agentId === 'orchestrator'
        ? '编排智能体会根据问题自动分派；也可以在上方选择一个专业智能体直接对话。'
        : `当前是「${cur ? cur.name : '专业智能体'}」的专属示例；其他问题请在上方切换智能体。`;
    }
    $$('.example-item', host).forEach((b) => {
      b.addEventListener('click', () => {
        const x = EXAMPLE_QUESTIONS[Number(b.dataset.example)];
        const sel = $('#batchSelect');
        if (x.code && sel) sel.value = x.code;
        updateBatchHint();
        askQuestion(x.q, x.code || undefined);
      });
    });
  }
  function updateBatchHint() {
    const sel = $('#batchSelect');
    const hint = $('#batchHint');
    if (!sel || !hint) return;
    hint.textContent = sel.value ? `当前批次 ${sel.value}，追问会沿用` : '不指定时智能体会追问；后续追问沿用批次';
  }

  /* ---------------- 对话 ---------------- */
  function emptyLogHtml() {
    const cur = state.platform && state.platform.agents.find((a) => a.id === state.agentId);
    const isOrchestrator = state.agentId === 'orchestrator';
    return `<div class="empty-log">
      <div class="empty-orbit">${icon('spark')}</div>
      <h4>${isOrchestrator ? '从一个具体任务开始' : '与「' + esc(cur ? cur.name : '专业智能体') + '」直接对话'}</h4>
      <p>${isOrchestrator ? '选一个示例，或在下方输入问题。编排智能体会判断是否需要调用工具、委派子智能体，还是先向你确认信息。' : esc(cur ? cur.description : '') + ' 它只能使用自己的工具白名单；超出职责的问题会提示你切换智能体。'}</p>
      <span class="empty-arrow">${icon('chevron')} 试试右侧示例任务</span>
    </div>`;
  }
  function resetChat() {
    const log = $('#chatLog');
    if (log) log.innerHTML = emptyLogHtml();
    $('#chatTitle').textContent = '新会话 · ' + (AGENT_LABEL[state.agentId] || '智能体');
    $('#sessionBadge').textContent = '独立会话 · 自动记忆';
    state.turns = 0;
    state.currentTitle = '';
  }
  function appendUser(text) {
    const log = $('#chatLog');
    log.appendChild(nodeFrom(`<div class="msg msg-user"><div class="user-bubble">${esc(text)}</div></div>`));
    scrollChat();
  }
  function appendPending() {
    const log = $('#chatLog');
    const activeName = AGENT_LABEL[state.agentId] || '智能体';
    const el = nodeFrom(`<div class="msg msg-agent" data-pending><div class="agent-avatar">${icon('spark')}</div><div class="agent-body"><div class="typing-row"><span class="typing-dots"><i></i><i></i><i></i></span><span>${esc(activeName)}正在规划、调用工具并核对依据…</span></div></div></div>`);
    log.appendChild(el);
    scrollChat();
    return el;
  }
  function stepsHtml(res) {
    const steps = res.steps || [];
    if (!steps.length) return '';
    const rows = steps.map((s, i) => `<div class="trace-step ${s.status === 'warn' ? 'is-warn' : ''}">
      <span class="step-num">${String(i + 1).padStart(2, '0')}</span>
      <div class="step-copy"><div class="step-title"><span>${esc(s.label || s.key || '步骤')}</span>${s.agent ? `<span class="step-agent">${esc(AGENT_LABEL[s.agent] || s.agent)}</span>` : ''}${s.tool && s.tool !== 'llm' && s.tool !== 'orchestrator' ? `<span class="step-tool">${esc(s.tool)}</span>` : ''}</div><p class="step-detail">${esc(s.detail || '')}</p></div>
    </div>`).join('');
    return `<details class="trace" open><summary><span class="summary-label">${icon('spark')}执行链路 · ${steps.length} 步</span><span class="summary-label">${res.engine === 'llm' ? '模型工具循环' : '本地工作流'} ${icon('chevron', 'chevron')}</span></summary><div class="trace-steps">${rows}</div></details>`;
  }
  function citationsHtml(res) {
    const list = res.citations || [];
    if (!list.length) return '';
    return `<div class="citations">${list.map((c) => `<div class="citation"><span class="citation-tag">引用</span><div class="citation-copy"><span class="citation-label">${esc(c.label || '')}</span><span class="citation-source">${esc(c.source || '')}${c.at ? ' · ' + esc(fmtDate(c.at)) : ''}</span></div></div>`).join('')}</div>`;
  }
  function actionsHtml(res) {
    return (res.actions || []).filter((a) => a && a.status === 'pending').map((a) => `<div class="action-box" data-action-wrap="${esc(a.id)}">
      <div class="action-copy"><strong>待确认动作 · 写操作尚未执行</strong><small>${esc(a.summary || '创建客服工单')}。只有点击确认后才会写入平台数据。</small></div>
      <button class="btn btn-primary" type="button" data-action-confirm="${esc(a.id)}">确认提交工单</button>
      <button class="btn btn-quiet" type="button" data-action-reject="${esc(a.id)}">取消</button>
    </div>`).join('');
  }
  function answerMeta(res) {
    const conf = Math.round((Number(res.confidence) || 0) * 100);
    const isAgent = res.mode === 'agent';
    return `<div class="meta-row">
      <span class="badge ${isAgent ? 'badge-blue' : 'badge-green'}">${icon(isAgent ? 'spark' : 'check')}${isAgent ? 'Agent 模式' : '工作流模式'}</span>
      <span class="badge badge-ghost">${esc(res.intentLabel || res.intent || '任务')}</span>
      <span class="badge badge-amber">置信度 ${conf}%</span>
      <span class="meta-item">${Number(res.elapsed) || 0} ms · ${(res.steps || []).length} 步${(res.toolsUsed || []).length ? ' · 工具 ' + esc(res.toolsUsed.join('、')) : ''}${res.model ? ' · ' + esc(res.model) : ''}</span>
    </div>`;
  }
  function appendAnswer(res) {
    const log = $('#chatLog');
    const el = nodeFrom(`<div class="msg msg-agent">
      <div class="agent-avatar">${icon('spark')}</div>
      <div class="agent-body"><div class="answer-card">
        <div class="answer-top"><span>田源可信 · ${esc(AGENT_LABEL[res.agent] || '编排智能体')}</span><span class="answer-time">${esc(fmtDate(new Date().toISOString()).slice(6))}</span></div>
        <div class="answer-text">${esc(res.answer || '')}</div>
        ${actionsHtml(res)}
        ${citationsHtml(res)}
        ${answerMeta(res)}
        ${stepsHtml(res)}
        ${(res.followups || []).length ? `<div class="followups"><span class="followups-label">继续追问</span>${res.followups.map((f) => `<button class="followup" type="button" data-followup="${esc(f)}">${esc(f)}</button>`).join('')}</div>` : ''}
      </div></div>
    </div>`);
    log.appendChild(el);
    scrollChat();
  }
  function appendError(message, retryQuestion) {
    const log = $('#chatLog');
    const el = nodeFrom(`<div class="msg msg-agent"><div class="agent-avatar">${icon('alert')}</div><div class="agent-body"><div class="answer-card"><div class="answer-top"><span>执行没有完成</span></div><div class="answer-text">${esc(message || '智能体运行失败')}</div></div></div></div>`);
    log.appendChild(el);
    scrollChat();
    if (retryQuestion) $('#questionInput').value = retryQuestion;
  }

  async function askQuestion(question, forcedCode) {
    const q = String(question || '').trim();
    if (!q) { toast('先输入一个问题', true); return; }
    if (state.asking) { toast('上一个任务还在执行，稍等一下'); return; }
    const log = $('#chatLog');
    const empty = $('.empty-log', log);
    if (empty) empty.remove();
    state.asking = true;
    const btn = $('#sendBtn');
    btn.disabled = true;
    $('#questionInput').value = '';
    appendUser(q);
    const pending = appendPending();
    const sel = $('#batchSelect');
    const code = forcedCode || (sel && sel.value) || '';
    const body = { question: q, agentId: state.agentId };
    if (code) body.code = code;
    if (state.sessionId) body.sessionId = state.sessionId;
    const started = performance.now();
    try {
      const res = await api('/api/agent/ask', { method: 'POST', body });
      const spent = performance.now() - started;
      if (spent < 500) await new Promise((r) => setTimeout(r, 500 - spent));
      pending.remove();
      if (res.sessionId) {
        writeSessionId(res.sessionId);
        state.turns += 1;
        $('#sessionBadge').textContent = `会话 · ${state.turns} 轮 · 自动记忆`;
      }
      if (!state.currentTitle) { state.currentTitle = q; $('#chatTitle').textContent = q.length > 30 ? q.slice(0, 30) + '…' : q; }
      if (res.data && res.data.code && sel && !sel.value) { sel.value = res.data.code; updateBatchHint(); }
      appendAnswer(res);
    } catch (e) {
      pending.remove();
      appendError(e.message || '智能体运行失败', q);
      toast(e.message || '请求失败', true);
    } finally {
      state.asking = false;
      btn.disabled = false;
      scrollChat();
    }
  }

  function bindChatEvents() {
    const log = $('#chatLog');
    log.addEventListener('click', async (e) => {
      const follow = e.target.closest('[data-followup]');
      if (follow) { await askQuestion(follow.dataset.followup); return; }
      const confirmBtn = e.target.closest('[data-action-confirm]');
      const rejectBtn = e.target.closest('[data-action-reject]');
      if (!confirmBtn && !rejectBtn) return;
      const actionId = (confirmBtn || rejectBtn).dataset.actionConfirm || rejectBtn.dataset.actionReject;
      const approve = !!confirmBtn;
      const wrap = e.target.closest('[data-action-wrap]');
      if (!actionId) return;
      $$('button', wrap).forEach((b) => { b.disabled = true; });
      try {
        const out = await api('/api/agent/actions/' + encodeURIComponent(actionId) + (approve ? '/confirm' : '/reject'), { method: 'POST', body: { sessionId: state.sessionId } });
        if (wrap) wrap.outerHTML = `<div class="action-done">${icon(approve ? 'check' : 'x')}<span>${esc(out.message || (approve ? '工单已提交' : '动作已取消'))}${approve && out.ticket ? '（工单 ' + esc(out.ticket.id) + '）' : ''}</span></div>`;
        toast(out.message || (approve ? '工单已提交' : '已取消'));
        if (approve) loadRuns();
      } catch (err) {
        $$('button', wrap).forEach((b) => { b.disabled = false; });
        toast(err.message || '动作处理失败', true);
      }
    });
  }

  /* ---------------- 评测与运行 ---------------- */
  function renderEvaluation(report) {
    const summary = $('#evalSummary');
    const results = $('#evalResults');
    if (!summary || !results) return;
    if (!report) {
      summary.innerHTML = '<p class="eval-note">还没有评测记录。点击右上角「运行本地评测」，使用 9 条内置用例检查平台的确定性工作流。<br>说明：未配置真实大模型 Key 时，不会发起真实模型调用。</p>';
      results.innerHTML = '';
      return;
    }
    summary.innerHTML = `<div class="eval-score"><strong>${report.passRate}%</strong><span>${report.passed}/${report.total} 条通过</span></div>
      <div class="eval-summary-meta">
        <span class="badge badge-green">${report.engine === 'llm' ? 'Agent 运行时' : '本地工作流'}</span>
        <span class="badge badge-ghost">平均 ${Number(report.avgLatencyMs) || 0} ms</span>
        <span class="badge badge-ghost">${esc(fmtDate(report.at))}</span>
      </div>
      <p class="eval-note">评测结果写入运行数据；逐条结果如下。未通过项会列出失败检查点。</p>`;
    results.innerHTML = (report.results || []).map((r) => {
      const failed = (r.checks || []).filter((c) => !c.passed).map((c) => c.name);
      return `<div class="eval-case">
        <div class="eval-case-head"><span class="eval-case-id">${esc(r.id)}</span><span class="eval-case-name">${esc(r.name || '')}</span><span class="eval-pass ${r.passed ? '' : 'eval-fail'}">${r.passed ? '✓ 通过' : '✗ 未通过'}</span></div>
        <p>${r.passed ? '意图与关键检查全部符合预期' : '未通过：' + esc(failed.join('、') || '未知')}${r.error ? ' · ' + esc(r.error) : ''}</p>
      </div>`;
    }).join('');
  }
  async function runEvaluation() {
    const btn = $('#evalBtn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    const old = btn.innerHTML;
    btn.textContent = '评测中…';
    try {
      const report = await api('/api/agent/evaluate', { method: 'POST', body: {} });
      renderEvaluation(report);
      toast(`评测完成：${report.passed}/${report.total} 通过（${report.passRate}%）`);
      loadPlatform();
      loadRuns();
    } catch (e) {
      toast(e.message || '评测失败', true);
    } finally {
      btn.disabled = false;
      btn.innerHTML = old;
    }
  }
  function renderRuns(data) {
    const host = $('#runList');
    if (!host) return;
    const items = (data && data.items) || [];
    if (!items.length) { host.innerHTML = '<p class="empty-note"><strong>还没有运行记录。</strong>回到工作台提一个问题，就能在「评测与运行」看到每次运行的步骤、工具、耗时与护栏状态。</p>'; return; }
    host.innerHTML = items.map((r) => {
      const mode = r.mode === 'agent' ? 'Agent 模式' : '工作流模式';
      const tools = (r.toolsUsed || []).filter((t) => t && t !== 'llm');
      return `<div class="run-item">
        <div><div class="run-question">${esc(r.question)}</div>
          <div class="run-meta"><span class="badge badge-ghost">${esc(AGENT_LABEL[r.agent] || '编排智能体')}</span><span class="badge ${r.mode === 'agent' ? 'badge-blue' : 'badge-green'}">${mode}</span><span>${esc(r.intentLabel || r.intent || '')}</span>${tools.length ? '<span>工具：' + esc(tools.join('、')) + '</span>' : ''}<span>${r.stepCount || 0} 步 · ${fmtMs(r.elapsed)}</span><span>${esc(fmtDate(r.at))}</span></div>
        </div>
        <div class="run-right"><span class="badge ${r.guardrailsOk ? 'badge-green' : 'badge-amber'}">${r.guardrailsOk ? '护栏通过' : '护栏告警'}</span>${(r.actions || []).length ? `<span>${r.actions.length} 个动作</span>` : ''}</div>
      </div>`;
    }).join('');
  }
  async function loadRuns() {
    try { renderRuns(await api('/api/agent/runs?limit=20')); } catch (e) { const host = $('#runList'); if (host) host.innerHTML = `<p class="empty-note">${esc(e.message || '运行记录加载失败')}</p>`; }
  }

  /* ---------------- 知识库 ---------------- */
  async function loadKB() {
    try {
      const d = await api('/api/agent/kb');
      state.kb = d.items || [];
      const host = $('#kbList');
      if (!host) return;
      $('#kbCount').textContent = `${state.kb.length} 篇`;
      host.innerHTML = state.kb.map((k) => `<details class="kb-item"><summary><span class="kb-title"><span class="kb-id">${esc(k.id)}</span>${esc(k.title)}</span><span class="kb-tags">${(k.tags || []).map((t) => `<span class="kb-tag">${esc(t)}</span>`).join('')}</span>${icon('chevron')}</summary><div class="kb-content">${esc(k.content)}</div></details>`).join('');
    } catch (e) { const host = $('#kbList'); if (host) host.innerHTML = `<p class="empty-note">${esc(e.message || '知识库加载失败')}</p>`; }
  }

  /* ---------------- 启动 ---------------- */
  async function init() {
    const scrim = document.createElement('div');
    scrim.className = 'sidebar-scrim';
    scrim.id = 'sidebarScrim';
    document.body.appendChild(scrim);
    bindNav();
    bindChatEvents();
    state.sessionId = readSessionId();
    resetChat();
    if (state.sessionId) $('#sessionBadge').textContent = '已恢复上次会话 · 继续追问';
    $('#agentTabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-agent-tab]');
      if (tab) selectAgent(tab.dataset.agentTab);
    });
    document.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('[data-agent-enter]');
      if (!btn) return;
      selectAgent(btn.dataset.agentEnter);
      switchView('workbench');
    });
    $('#newSessionBtn').addEventListener('click', () => {
      if (state.asking) { toast('任务执行中，请稍后再新建会话'); return; }
      writeSessionId('');
      resetChat();
      toast('已新建会话');
    });
    $('#askForm').addEventListener('submit', (e) => { e.preventDefault(); askQuestion($('#questionInput').value); });
    $('#questionInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#askForm').requestSubmit(); }
    });
    $('#batchSelect').addEventListener('change', updateBatchHint);
    $('#evalBtn').addEventListener('click', runEvaluation);
    $('#refreshRunsBtn').addEventListener('click', loadRuns);
    await Promise.all([loadDemo(), loadPlatform(), loadKB(), loadRuns()]);
    updateComposerForAgent();
    renderEvaluation(state.platform && state.platform.stats && state.platform.stats.lastEvaluation);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
