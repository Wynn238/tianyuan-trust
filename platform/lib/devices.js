'use strict';
/**
 * 设备台账（演示数据）
 *
 * 设备类型参照市面上已在农业场景实际部署的机型：
 * - TP-WMS-1Z 无线农业气象综合监测站（托普云农）
 * - TPSQ-W-1 无线土壤墒情监测站（托普云农）
 * - 农眼® 智能监测基站 / 田间相机（大气候农业）
 * - CT111 无线温湿度记录仪（GPRS + GPS，冷链）
 * - LD-G24S 承诺达标合格证检测打印一体机（莱恩德）
 *
 * 本文件只生成演示读数，不对接真实网关；编号与读数按批次码稳定派生，
 * 同一批次每次刷新结果一致，便于演示与截图。
 */

const CATALOG = [
  {
    key: 'station',
    name: '无线农业气象综合监测站',
    model: 'TP-WMS-1Z',
    vendor: '托普云农',
    metrics: ['空气温度', '空气湿度', '光照', '风速'],
  },
  {
    key: 'soil',
    name: '无线土壤墒情监测站',
    model: 'TPSQ-W-1',
    vendor: '托普云农',
    metrics: ['土壤含水率', '土壤温度', 'EC'],
  },
  {
    key: 'eye',
    name: '农眼® 智能监测基站',
    model: 'AE-BASE',
    vendor: '大气候农业',
    metrics: ['田间图像', '长势'],
  },
  {
    key: 'cold',
    name: '无线温湿度记录仪',
    model: 'CT111',
    vendor: '冷链记录仪',
    metrics: ['库温', '湿度', '定位'],
  },
  {
    key: 'cert',
    name: '合格证检测打印一体机',
    model: 'LD-G24S',
    vendor: '莱恩德',
    metrics: ['农残抑制率', '合格证'],
  },
];

function hash(str) {
  const s = String(str || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function pick(seed, min, max, digits) {
  const h = hash(seed);
  const v = min + (h % 1000) / 1000 * (max - min);
  return Number(v.toFixed(digits == null ? 1 : digits));
}

function deviceCode(seed, prefix) {
  const h = hash(seed).toString(16).toUpperCase().padStart(8, '0');
  return prefix + '-' + h.slice(0, 4);
}

function readingsFor(key, seed) {
  if (key === 'station') {
    return [
      { label: '空气温度', value: pick(seed + 't', 14, 28, 1) + ' ℃', warn: false },
      { label: '空气湿度', value: pick(seed + 'h', 45, 85, 0) + ' %', warn: false },
      { label: '光照', value: pick(seed + 'l', 8, 62, 1) + ' 千 lx', warn: false },
      { label: '风速', value: pick(seed + 'w', 0.4, 3.6, 1) + ' m/s', warn: false },
    ];
  }
  if (key === 'soil') {
    const m = pick(seed + 'm', 12, 32, 1);
    return [
      { label: '土壤含水率', value: m + ' %', warn: m < 16 },
      { label: '土壤温度', value: pick(seed + 'st', 12, 24, 1) + ' ℃', warn: false },
      { label: 'EC', value: pick(seed + 'ec', 0.3, 1.4, 2) + ' mS/cm', warn: false },
    ];
  }
  if (key === 'eye') {
    return [
      { label: '今日抓图', value: pick(seed + 'img', 18, 46, 0) + ' 张', warn: false },
      { label: '长势识别', value: '正常，无明显病斑', warn: false },
    ];
  }
  if (key === 'cold') {
    const t = pick(seed + 'cold', -1, 6, 1);
    return [
      { label: '库温', value: t + ' ℃', warn: t > 4 },
      { label: '湿度', value: pick(seed + 'ch', 76, 94, 0) + ' %', warn: false },
      { label: '定位', value: '厂区内，未越界', warn: false },
    ];
  }
  return [
    { label: '农残抑制率', value: pick(seed + 'res', 6, 38, 0) + ' %', warn: false },
    { label: '合格证', value: '已开具 1 张', warn: false },
  ];
}

/** 为一台设备生成稳定的演示状态与读数 */
function makeDevice(batch, spec) {
  const seed = batch.code + '|' + spec.key;
  const h = hash(seed);
  const offline = false;
  const minutes = 2 + (h % 47);
  return {
    key: spec.key,
    name: spec.name,
    model: spec.model,
    vendor: spec.vendor,
    code: deviceCode(seed, spec.key.slice(0, 2).toUpperCase()),
    plot: batch.plot,
    online: !offline,
    lastSeen: offline ? `离线约 ${2 + (h % 6)} 小时` : `${minutes} 分钟前`,
    readings: readingsFor(spec.key, seed),
  };
}

/** 某批次的设备清单：固定 5 台，其中 1 台按批次哈希离线，用于演示离线与在线的差异 */
function devicesFor(batch) {
  const list = CATALOG.map((spec) => makeDevice(batch, spec));
  let idx = 0;
  let best = -1;
  list.forEach((d, i) => {
    const v = hash(batch.code + '|' + d.key) % 5;
    if (v > best) { best = v; idx = i; }
  });
  const off = list[idx];
  off.online = false;
  off.lastSeen = `离线约 ${2 + (hash(batch.code) % 6)} 小时`;
  return list;
}

/** 农户全部批次的设备台账 */
function forBatches(batches) {
  return (batches || []).map((b) => {
    const devices = devicesFor(b);
    return {
      batchId: b.id,
      code: b.code,
      plot: b.plot,
      devices,
      summary: {
        total: devices.length,
        online: devices.filter((d) => d.online).length,
        warnings: devices.reduce((n, d) => n + (d.readings || []).filter((r) => r.warn).length, 0),
      },
    };
  });
}

module.exports = { CATALOG, devicesFor, forBatches };
