'use strict';
/**
 * 可信度与背书
 * 设计口径见 AGENT_PLATFORM.md；本实现为其简化版，仅用于课程演示。
 *
 * 政府角色按“申农链”的思路处理：平台不设政府操作界面，
 * 政府的参与体现为“既有监管系统产生的凭证 + 政务节点签名”，
 * 由数据汇入平台，平台只负责校验与展示。
 */

const GOV = 'gov';
const THIRD = 'third_party';
const PLATFORM = 'platform';

/** 稳定伪哈希：同一输入永远得到同一串，仅用于演示“凭证摘要” */
function digest(input) {
  const s = String(input || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ('00000000' + h.toString(16)).slice(-8);
}

/** 凭证摘要（演示用，不是真实签名） */
function fakeHash(seed) {
  return '0x' + digest(seed) + digest(seed + '|salt');
}

/**
 * 背书清单
 * - 检测报告：来自第三方检测机构，已有数据
 * - 合格证 / 认证 / 地标：模拟“政务系统共享”的凭证，只对有品牌资质的商品生成
 */
function endorsementsOf(batch, product, tests) {
  const list = [];
  const b = batch || {};
  const p = product || {};

  (tests || []).forEach((t) => {
    list.push({
      type: 'lab_report',
      label: '检测报告',
      issuer: t.lab,
      issuerType: THIRD,
      refNo: t.reportNo,
      signedAt: t.at,
      hash: fakeHash(t.reportNo || b.code),
      note: '第三方检测机构出具',
    });
  });

  if (p.greenFood || p.geoIndication) {
    list.push({
      type: 'commitment_cert',
      label: '承诺达标合格证',
      issuer: '县级农业农村局',
      issuerType: GOV,
      refNo: 'CN-' + String(b.code || '').replace(/[^0-9]/g, '').slice(0, 10),
      signedAt: b.harvestedAt,
      hash: fakeHash('cert|' + b.code),
      note: '政务系统共享，监管节点签名',
    });
  }

  if (p.greenFood) {
    list.push({
      type: 'green_food',
      label: '绿色食品认证',
      issuer: '中国绿色食品发展中心',
      issuerType: GOV,
      refNo: 'LB-' + digest(b.code).toUpperCase(),
      signedAt: b.harvestedAt,
      hash: fakeHash('green|' + b.code),
      note: '有效期内的认证结论',
    });
  }

  if (p.geoIndication) {
    list.push({
      type: 'geo_indication',
      label: '地理标志登记',
      issuer: '农业农村部',
      issuerType: GOV,
      refNo: 'AGI-' + digest(p.id || b.code).toUpperCase(),
      signedAt: b.harvestedAt,
      hash: fakeHash('geo|' + b.code),
      note: '农产品地理标志登记证书',
    });
  }

  return list;
}

const LEVEL = { gov: 1.0, third_party: 0.85, platform: 0.7, none: 0.4 };

function endorseLevelOf(list) {
  if (!list.length) return LEVEL.none;
  return list.reduce((max, e) => Math.max(max, LEVEL[e.issuerType] || LEVEL.none), 0);
}

function autoRateOf(records) {
  const rs = records || [];
  if (!rs.length) return 0;
  const auto = rs.filter((r) => r.method === 'iot' || r.method === 'api').length;
  return auto / rs.length;
}

/** 交叉一致率（简化）：链路完整、检测结论合格、有用药间隔期核算依据 */
function crossRateOf(records, tests, chainOk) {
  let v = 0.5;
  if (chainOk) v += 0.2;
  const labOk = (tests || []).some((t) => /符合|合格/.test(String(t.conclusion || '')));
  if (labOk) v += 0.3;
  return Math.min(1, v);
}

function gradeOf(score) {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  return 'D';
}

/** 完整可信度档案 */
function of(batch, product, records, tests, chainOk) {
  const endorsements = endorsementsOf(batch, product, tests);
  const autoRate = autoRateOf(records);
  const crossRate = crossRateOf(records, tests, chainOk !== false);
  const endorseLevel = endorseLevelOf(endorsements);

  let score = Math.round(40 * autoRate + 30 * crossRate + 30 * endorseLevel);
  // 规则：没有任何背书凭证，最高只能评 C 档
  if (!endorsements.length) score = Math.min(score, 69);

  const hasGov = endorsements.some((e) => e.issuerType === GOV);
  const hasLab = endorsements.some((e) => e.type === 'lab_report');

  return {
    score,
    grade: gradeOf(score),
    autoRate,
    crossRate,
    endorseLevel,
    endorsements,
    capped: !endorsements.length,
    checklist: [
      { key: 'plot', label: '地块上图', ok: !!(batch && batch.plotGeo) },
      { key: 'records', label: '农事记录', ok: (records || []).length > 0 },
      { key: 'lab', label: '检测报告', ok: hasLab },
      { key: 'gov', label: '政府背书', ok: hasGov },
    ],
    hasGov,
    hasLab,
  };
}

/** 批次列表用的摘要 */
function summary(batch, product, records, tests, chainOk) {
  const t = of(batch, product, records, tests, chainOk);
  return {
    score: t.score, grade: t.grade, autoRate: t.autoRate,
    hasGov: t.hasGov, hasLab: t.hasLab, capped: t.capped,
    checklist: t.checklist,
  };
}

module.exports = { GOV, THIRD, PLATFORM, endorsementsOf, of, summary, autoRateOf, gradeOf };
