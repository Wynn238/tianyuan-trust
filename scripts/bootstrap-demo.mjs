import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PLATFORM = path.join(ROOT, 'platform');
const PORT = Number(process.env.PORT) || 8848;
const URL = `http://127.0.0.1:${PORT}/agent.html`;

function openBrowser() {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', URL], { stdio: 'ignore', detached: true });
    return;
  }
  const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(command, [URL], { stdio: 'ignore', detached: true });
}

async function healthy() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(900) });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    if (await healthy()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error('需要 Node.js 22 或更高版本。当前版本：' + process.versions.node);
  process.exit(1);
}
if (!existsSync(PLATFORM) || !existsSync(path.join(PLATFORM, 'server.js'))) {
  console.error('找不到 platform/server.js，请在仓库根目录执行本脚本。');
  process.exit(1);
}
if (await healthy()) {
  console.log(`检测到平台已在运行：${URL}`);
  if (!process.env.NO_OPEN) openBrowser();
  process.exit(0);
}

console.log('正在启动田源可信智能体平台（零依赖，无需 npm install）…');
console.log('首次启动会用 data/dataset.json 生成演示数据和 data/platform.json。');
const server = spawn(process.execPath, ['server.js'], {
  cwd: PLATFORM,
  env: { ...process.env, PORT: String(PORT) },
  stdio: 'inherit',
});

server.on('exit', (code) => process.exit(code || 0));
process.on('SIGINT', () => {
  server.kill('SIGINT');
  setTimeout(() => process.exit(0), 300);
});

if (await waitForServer()) {
  console.log(`\n打开：${URL}`);
  if (!process.env.NO_OPEN) openBrowser();
} else {
  console.error(`服务没有在预期时间内就绪，请手动打开 ${URL}`);
}
