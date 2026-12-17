/* 角色主页的显眼 AI 智能体入口：消费者 / 农户 / 员工（按员工角色定制标题） */
(function () {
  'use strict';

  const SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="m18.5 16 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z"/></svg>';
  const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12h15"/><path d="m13.5 6 6 6-6 6"/></svg>';

  const CONFIGS = {
    consumer: {
      eyebrow: 'AI 智能体 · 消费者助手',
      title: '买之前，<em>先问问这批货。</em>',
      desc: '“打过几次药、农残合格吗、冷链正常吗？”让智能体用这批货的档案、检测报告与规则库回答你，关键结论附上出处。',
      chips: [
        { label: '这箱梨打过几次药', q: '这箱梨打过几次药', code: 'TY-2026-0912-DS' },
        { label: '检测报告里农残合格吗', q: '检测报告里农残合格吗', code: 'TY-2026-0912-DS' },
        { label: '冷链温度正常吗', q: '冷链温度正常吗', code: 'TY-2026-0912-DS' },
      ],
      cta: '进入消费者智能体',
      note: '支持溯源、检测、冷链与选购问答；也可在溯源码页直接提问',
    },
    farmer: {
      eyebrow: 'AI 智能体 · 农户经营助手',
      title: '记录、文案、检测，<em>让智能体先帮你。</em>',
      desc: '选一个批次，让智能体帮你生成朋友圈文案、核对用药间隔期、解读检测报告；内容基于批次档案与平台规则库，发布前由你确认。',
      chips: [
        { label: '帮我写一条朋友圈文案', q: '帮我给这个批次写一条朋友圈文案', code: 'TY-2026-0912-DS' },
        { label: '这箱梨打过几次药', q: '这箱梨打过几次药', code: 'TY-2026-0912-DS' },
        { label: '检测报告里农残合格吗', q: '检测报告里农残合格吗', code: 'TY-2026-0912-DS' },
      ],
      cta: '打开农户经营助手',
      note: '文案与记录由 AI 辅助生成，发布或提交前请核对',
    },
    admin: {
      eyebrow: 'AI 智能体 · 员工助手',
      title: '重复查询交给智能体，<em>把判断留给人。</em>',
      desc: '查批次、读检测、看规则；智能体基于平台数据给出依据，复杂审核与处置决定仍由你确认。',
      chips: [
        { label: '检测报告里农残合格吗', q: '检测报告里农残合格吗', code: 'TY-2026-0912-DS' },
        { label: '这批货有没有质量风险', q: '这批货有没有质量风险', code: 'TY-2026-0912-DS' },
        { label: '冷链温度正常吗', q: '冷链温度正常吗', code: 'TY-2026-0912-DS' },
      ],
      cta: '打开智能体工作台',
      note: '按员工角色权限使用；写操作仍需人工确认',
    },
  };

  const STAFF_CONFIGS = {
    super_admin: { eyebrow: 'AI 智能体 · 平台运营助手', title: '先问一句，<em>再看全局。</em>', desc: '让智能体帮你核对批次记录、检测结论与质量预警，把时间留给经营判断。' },
    auditor: { eyebrow: 'AI 智能体 · 审核助手', title: '审核材料，<em>先让智能体帮你核对。</em>', desc: '查批次农事记录、检测结论与规则口径，辅助商品审核与农户审核；审批决定仍由你确认。' },
    qa: { eyebrow: 'AI 智能体 · 质检助手', title: '检测和存证，<em>先让智能体核对。</em>', desc: '解读检测报告、核对哈希链、查看待处置预警；报告结论以检测机构为准。' },
    cs: { eyebrow: 'AI 智能体 · 客服助手', title: '规则先查清，<em>回复更稳妥。</em>', desc: '查冷链、读规则、解读批次检测；转人工工单由消费者确认后提交。' },
    finance: { eyebrow: 'AI 智能体 · 财务助手', title: '价格与规则，<em>先问清楚。</em>', desc: '拆解价格构成、核对佣金与结算口径；演示数据不构成真实打款凭证。' },
    origin_ops: { eyebrow: 'AI 智能体 · 产地运营助手', title: '产地和批次，<em>先看证据。</em>', desc: '查询批次产地、农事记录、检测报告与可信度，辅助日常产地运营。' },
    sys_admin: { eyebrow: 'AI 智能体 · 系统管理员助手', title: '平台的问题，<em>先问智能体。</em>', desc: '了解智能体能力和规则口径；模型配置、评测和运行记录在后台管理。' },
  };

  function linkFor(chip) {
    let href = '/agent.html?ask=' + encodeURIComponent(chip.q);
    if (chip.code) href += '&code=' + encodeURIComponent(chip.code);
    return href;
  }

  function render(cfg) {
    const chips = (cfg.chips || []).map((c) => `<a class="rai__chip" href="${linkFor(c)}">${escapeHtml(c.label || c.q)}${ARROW}</a>`).join('');
    return `<div class="rai__main">
      <p class="rai__eyebrow">${SPARK}<span>${escapeHtml(cfg.eyebrow)}</span></p>
      <h2 class="rai__title">${cfg.title}</h2>
      <p class="rai__desc">${escapeHtml(cfg.desc)}</p>
      <div class="rai__chips">${chips}</div>
    </div>
    <div class="rai__side">
      <div class="rai__orb">${SPARK}</div>
      <a class="rai__cta" href="/agent.html">${escapeHtml(cfg.cta)}${ARROW}</a>
      <span class="rai__note">${escapeHtml(cfg.note)}</span>
    </div>`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function init() {
    const nodes = Array.from(document.querySelectorAll('[data-role-ai]'));
    if (!nodes.length) return;
    if (window.Auth && Auth.ready) { try { await Auth.ready; } catch (e) { /* ignore */ } }
    const user = window.Auth && Auth.getUser ? Auth.getUser() : null;
    nodes.forEach((node) => {
      const type = node.dataset.roleAi || 'consumer';
      let cfg = CONFIGS[type] || CONFIGS.consumer;
      if (type === 'admin' && user && user.role === 'admin' && user.staffRole && STAFF_CONFIGS[user.staffRole]) {
        cfg = Object.assign({}, cfg, STAFF_CONFIGS[user.staffRole]);
      }
      node.innerHTML = render(cfg);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
