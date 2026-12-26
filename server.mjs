/**
 * W15 · 单端口服务：Mock API + 静态托管 + SPA History Fallback
 *
 * 一个文件干三件事，正好对应任务 3 的部署验证：
 * 1. /api/*  —— Mock API（内存数据）
 *      GET    /api/todos        列表
 *      POST   /api/todos        新建（{ text }）
 *      PUT    /api/todos/:id    更新（{ text?, completed? }）
 *      DELETE /api/todos/:id    删除（204 无响应体）
 *      GET    /api/stats        统计 { total, active, done }
 *    其余 /api/* 一律 JSON 404，绝不落到 index.html。
 * 2. 静态资源 —— dist/ 里真实存在的文件原样返回（/assets/xxx.js、/favicon…）
 * 3. SPA History Fallback —— 无扩展名的前端路由（/、/todos、/archive、/settings…）回退 index.html；
 *    带扩展名的资源找不到 → 404，不能拿 index.html 顶替
 *    （浏览器拿到 HTML 却按 JS 解析，会报一堆「Unexpected token <」的难懂错误）。
 *
 * 端口：process.env.PORT || 8080，监听 0.0.0.0（部署平台/反代要求）。
 * 本地开发：vite.config.ts 的 proxy 把 /api 原样转发到这里（不再 rewrite 掉前缀）。
 *
 * 故障注入（只认请求头 x-mock-mode，方便真走一遍网络去验证错误分支，不是前端假造状态）：
 *   500         任意接口返回 500 JSON
 *   404         任意接口返回 404 JSON
 *   bad-json    返回 200 但 body 是 HTML（验证 res.json() 的解析失败分支）
 *   bad-shape   返回 200 JSON 但结构不是任务数组（验证运行时结构校验）
 *   biz-error   返回 200 { ok:false, error }（业务错误）
 *   stats-500   仅 /api/stats 返回 500（验证「stats 挂了 todos 照常显示」）
 *   delay:<ms>  延迟 ms 后再响应（验证加载态 / 取消 / 竞态）
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 静态目录：本地/常规部署是 dist/；纯静态产物包（没有 dist/）退到 static/；也可用 STATIC_DIR 显式指定
const STATIC_FALLBACK = existsSync(path.join(__dirname, 'dist')) ? 'dist' : 'static';
const DIST_DIR = path.resolve(__dirname, process.env.STATIC_DIR ?? STATIC_FALLBACK);
const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const MAX_BODY_BYTES = 16 * 1024;
const MAX_TEXT_LENGTH = 100;

/** 初始数据（测试脚本每个用例前用 POST /api/__reset 复位到这里） */
const INITIAL_TODOS = [
  { id: 101, text: '整理 W15 实验报告', completed: false },
  { id: 102, text: '跑一遍 npm run build', completed: true },
  { id: 103, text: '把 V5.0 部署上线', completed: false },
];
const INITIAL_NEXT_ID = 104;

/** 内存数据（重启即复位：Mock 就是模拟后端，够验证接口行为即可） */
let nextId = INITIAL_NEXT_ID;
let todos = INITIAL_TODOS.map((t) => ({ ...t }));

function resetMock() {
  nextId = INITIAL_NEXT_ID;
  todos = INITIAL_TODOS.map((t) => ({ ...t }));
}

function statsOf(list) {
  const done = list.filter((t) => t.completed).length;
  return { total: list.length, active: list.length - done, done };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(text);
}

function sendEmpty(res, status) {
  res.writeHead(status, { 'Cache-Control': 'no-store' });
  res.end();
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim() === '') {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('BAD_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isRecord(value) {
  return typeof value === 'object' && value !== null;
}

/** 校验任务文本：返回 { text } 或 { error }（业务规则与前端 todo.ts 保持一致：非空、≤100 字） */
function validateText(raw) {
  if (typeof raw !== 'string') return { error: '任务内容必须是字符串' };
  const text = raw.trim();
  if (text === '') return { error: '任务内容不能为空' };
  if (text.length > MAX_TEXT_LENGTH) return { error: `任务内容不能超过 ${MAX_TEXT_LENGTH} 字` };
  return { text };
}

async function handleTodosCollection(req, res) {
  if (req.method === 'GET') {
    sendJson(res, 200, todos);
    return;
  }

  if (req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: '请求体不是合法 JSON' });
      return;
    }

    const checked = validateText(isRecord(body) ? body.text : undefined);
    if ('error' in checked) {
      // 业务拒绝：HTTP 200 + { ok:false }，前端应把它识别成「业务错误」而不是 HTTP 错误
      sendJson(res, 200, { ok: false, error: checked.error });
      return;
    }

    const todo = { id: nextId, text: checked.text, completed: false };
    nextId += 1;
    todos = [...todos, todo];
    sendJson(res, 201, todo);
    return;
  }

  sendJson(res, 405, { error: `不支持的方法：${req.method} /api/todos` });
}

async function handleTodoItem(req, res, id) {
  const current = todos.find((t) => t.id === id);
  if (current === undefined) {
    sendJson(res, 404, { error: `任务 ${id} 不存在` });
    return;
  }

  if (req.method === 'DELETE') {
    todos = todos.filter((t) => t.id !== id);
    sendEmpty(res, 204);
    return;
  }

  if (req.method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: '请求体不是合法 JSON' });
      return;
    }

    const patch = isRecord(body) ? body : {};
    const next = { ...current };

    if (typeof patch.completed === 'boolean') {
      next.completed = patch.completed;
    }
    if (patch.text !== undefined) {
      const checked = validateText(patch.text);
      if ('error' in checked) {
        sendJson(res, 200, { ok: false, error: checked.error });
        return;
      }
      next.text = checked.text;
    }

    todos = todos.map((t) => (t.id === id ? next : t));
    sendJson(res, 200, next);
    return;
  }

  sendJson(res, 405, { error: `不支持的方法：${req.method} /api/todos/${id}` });
}

async function handleApi(req, res, url) {
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
  const mode = String(req.headers['x-mock-mode'] ?? '');

  // 测试辅助：把内存数据复位（不是业务接口，名字带 __ 前缀）
  if (pathname === '/api/__reset' && req.method === 'POST') {
    resetMock();
    sendJson(res, 200, { ok: true });
    return;
  }

  // 故障注入：延迟（用于验证加载态 / 取消 / 竞态）
  const delayMatch = /^delay:(\d+)$/.exec(mode);
  if (delayMatch !== null) {
    await sleep(Number(delayMatch[1]));
  }

  if (mode === 'delay-only' || mode === '') {
    // 正常走下面的业务处理
  } else if (mode === '500' || (mode === 'stats-500' && pathname === '/api/stats')) {
    sendJson(res, 500, { error: '服务器内部错误（Mock 注入 500）' });
    return;
  } else if (mode === '404') {
    sendJson(res, 404, { error: '资源不存在（Mock 注入 404）' });
    return;
  } else if (mode === 'bad-json') {
    sendText(res, 200, '<!doctype html><html><body>not json</body></html>', 'text/html; charset=utf-8');
    return;
  } else if (mode === 'bad-shape') {
    sendJson(res, 200, { ok: true, items: [] });
    return;
  } else if (mode === 'biz-error') {
    sendJson(res, 200, { ok: false, error: 'Mock：业务处理失败（注入）' });
    return;
  }

  if (pathname === '/api/todos') {
    await handleTodosCollection(req, res);
    return;
  }

  const itemMatch = /^\/api\/todos\/(\d+)$/.exec(pathname);
  if (itemMatch !== null) {
    await handleTodoItem(req, res, Number(itemMatch[1]));
    return;
  }

  if (pathname === '/api/stats' && req.method === 'GET') {
    sendJson(res, 200, statsOf(todos));
    return;
  }

  sendJson(res, 404, { error: `接口不存在：${req.method} ${pathname}` });
}

// ---------------- 静态托管 + SPA History Fallback ----------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

/** 在 dist 里找请求路径对应的真实文件；只能落在 dist 目录内部（防 ../ 目录穿越） */
function resolveStaticFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { bad: true };
  }

  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const target = path.resolve(DIST_DIR, rel);
  if (target !== DIST_DIR && !target.startsWith(DIST_DIR + path.sep)) {
    return { forbidden: true };
  }

  try {
    const info = statSync(target);
    if (info.isFile()) return { file: target };
  } catch {
    // 文件不存在：走下面的「缺失」分支
  }
  return { missing: true };
}

async function sendFile(req, res, filePath) {
  const data = await readFile(filePath);
  const type = MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  const headers = { 'Content-Type': type };
  // index.html 不缓存（它引用的是带 hash 的资源名）；assets 下的文件带 hash，可长缓存
  if (path.basename(filePath) === 'index.html') {
    headers['Cache-Control'] = 'no-cache';
  } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  }
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : data);
}

async function handleStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed');
    return;
  }

  const resolved = resolveStaticFile(url.pathname);
  if (resolved.bad) {
    sendText(res, 400, 'Bad Request');
    return;
  }
  if (resolved.forbidden) {
    sendText(res, 403, 'Forbidden');
    return;
  }
  if (resolved.file !== undefined) {
    await sendFile(req, res, resolved.file);
    return;
  }

  // 缺失：带扩展名 = 静态资源 → 必须 404；无扩展名 = 前端路由 → 回退 index.html
  if (path.extname(url.pathname) !== '') {
    sendText(res, 404, '404 Not Found');
    return;
  }

  const indexFile = path.join(DIST_DIR, 'index.html');
  try {
    const html = await readFile(indexFile);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : html);
  } catch {
    sendText(res, 503, 'dist/ 还没有构建产物：先 npm run build，再启动本服务');
  }
}

// ---------------- 启动 ----------------

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
  const handler = isApi ? handleApi(req, res, url) : handleStatic(req, res, url);

  handler.catch(() => {
    if (res.headersSent) return;
    if (isApi) sendJson(res, 500, { error: 'Mock server 内部异常' });
    else sendText(res, 500, 'Internal Server Error');
  });
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`[w15] server listening on http://${HOST}:${PORT}  (API /api/todos /api/stats, static: dist/)`);
});
