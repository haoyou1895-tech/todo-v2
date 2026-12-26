/**
 * W15 API 契约验证脚本（对照 ai-review/evidence/w15-api-check.txt）
 *
 * 直接对本地 server.mjs（http://localhost:8080）发请求，不走浏览器：
 * 验证 Mock API 的 CRUD 契约 + 四类错误的真实响应形状 +
 * 部署要用的 SPA History Fallback 行为。
 *
 * 跑法：node ai-review/w15-api-check.mjs
 */

import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const EVIDENCE = path.resolve('ai-review/evidence/w15-api-check.txt');
fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });

const lines = [];
const failures = [];
let total = 0;

function log(msg) {
  console.log(msg);
  lines.push(msg);
}

function check(name, actual, expected) {
  total += 1;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) {
    log(`        实际=${JSON.stringify(actual)}`);
    log(`        预期=${JSON.stringify(expected)}`);
    failures.push(name);
  }
  return ok;
}

const jsonHeaders = { Accept: 'application/json', 'Content-Type': 'application/json' };

async function api(method, p, { body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${p}`, {
    method,
    headers: { ...jsonHeaders, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text === '' ? null : JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, type: res.headers.get('content-type') ?? '', text, data };
}

async function reset() {
  await fetch(`${BASE}/api/__reset`, { method: 'POST' });
}

log(`BASE = ${BASE}`);
log('');

// ============ A. Mock API 基本契约（CRUD） ============
await reset();

{
  const r = await api('GET', '/api/todos');
  check('A1 GET /api/todos → 200，返回 3 条初始任务', r.status, 200);
  check('A2 列表每条都是合法 Todo 结构（id:number / text:string / completed:boolean）', [
    r.data?.length,
    r.data?.[0]?.id,
    typeof r.data?.[0]?.text,
    typeof r.data?.[0]?.completed,
  ], [3, 101, 'string', 'boolean']);
  log(`        响应：${r.text}`);
}
{
  const r = await api('GET', '/api/stats');
  check('A3 GET /api/stats → 200 { total:3, active:2, done:1 }', r.data, { total: 3, active:2, done: 1 });
}
{
  const r = await api('POST', '/api/todos', { body: { text: '写一条新任务' } });
  check('A4 POST /api/todos → 201，返回服务端分配 id 的那条', [r.status, r.data?.id, r.data?.text, r.data?.completed], [201, 104, '写一条新任务', false]);
}
{
  const r = await api('POST', '/api/todos', { body: { text: '   ' } });
  check('A5 POST 空文本 → 200 { ok:false, error }（业务错误，不是 HTTP 错误）', [r.status, r.data], [200, { ok: false, error: '任务内容不能为空' }]);
}
{
  const r = await api('PUT', '/api/todos/104', { body: { completed: true } });
  check('A6 PUT /api/todos/104 { completed:true } → 200 completed=true', [r.status, r.data?.completed, r.data?.text], [200, true, '写一条新任务']);
}
{
  const r = await api('PUT', '/api/todos/104', { body: { text: '改一下文本' } });
  check('A7 PUT /api/todos/104 { text } → 200 text 已更新', [r.status, r.data?.text, r.data?.completed], [200, '改一下文本', true]);
}
{
  const r = await api('DELETE', '/api/todos/104');
  check('A8 DELETE /api/todos/104 → 204，body 为空（不能当 JSON 解析）', [r.status, r.text.length], [204, 0]);
}
{
  const r = await api('DELETE', '/api/todos/104');
  check('A9 删除不存在的 id → 404 { error }', [r.status, typeof r.data?.error], [404, 'string']);
}
{
  const r = await api('GET', '/api/todos/101');
  check('A10 不支持的接口方法（GET /api/todos/101）→ 405 JSON（不会落到 index.html）', [r.status, r.type.includes('json')], [405, true]);
}
{
  const list = await api('GET', '/api/todos');
  check('A11 增删改后列表回到初始 3 条', list.data?.length, 3);
}

log('');

// ============ B. 故障注入：四类错误的响应形状 ============
{
  const r = await api('GET', '/api/todos', { headers: { 'x-mock-mode': '500' } });
  check('B1 x-mock-mode:500 → HTTP 500 + JSON 错误体（response.ok=false）', [r.status, typeof r.data?.error], [500, 'string']);
}
{
  const r = await api('GET', '/api/todos', { headers: { 'x-mock-mode': '404' } });
  check('B2 x-mock-mode:404 → HTTP 404', r.status, 404);
}
{
  const r = await api('GET', '/api/todos', { headers: { 'x-mock-mode': 'bad-shape' } });
  check('B3 x-mock-mode:bad-shape → HTTP 200 但结构是对象不是数组', [r.status, Array.isArray(r.data)], [200, false]);
}
{
  const r = await api('GET', '/api/todos', { headers: { 'x-mock-mode': 'biz-error' } });
  check('B4 x-mock-mode:biz-error → HTTP 200 { ok:false, error }（业务错误）', [r.status, r.data], [200, { ok: false, error: 'Mock：业务处理失败（注入）' }]);
}
{
  const r = await fetch(`${BASE}/api/todos`, { headers: { 'x-mock-mode': 'bad-json' } });
  const text = await r.text();
  check('B5 x-mock-mode:bad-json → HTTP 200 但 body 是 HTML（res.json() 抛 SyntaxError）', [r.status, r.headers.get('content-type')?.includes('text/html'), text.startsWith('<!doctype html>')], [200, true, true]);
}
{
  const stats = await api('GET', '/api/stats', { headers: { 'x-mock-mode': 'stats-500' } });
  const todos = await api('GET', '/api/todos', { headers: { 'x-mock-mode': 'stats-500' } });
  check('B6 x-mock-mode:stats-500 → stats 500、同一请求头下 todos 仍 200（两接口独立）', [stats.status, todos.status], [500, 200]);
}
{
  const t0 = Date.now();
  const r = await api('GET', '/api/todos', { headers: { 'x-mock-mode': 'delay:300' } });
  const elapsed = Date.now() - t0;
  check('B7 x-mock-mode:delay:300 → 200 且耗时 ≥ 280ms（延迟注入生效）', [r.status, elapsed >= 280], [200, true]);
  log(`        实测耗时=${elapsed}ms`);
}

log('');

// ============ C. 部署要用的静态托管 + SPA History Fallback ============
{
  const r = await fetch(`${BASE}/todos`);
  const text = await r.text();
  check('C1 GET /todos（前端路由）→ 200 text/html，返回 index.html', [r.status, r.headers.get('content-type')?.includes('text/html'), text.includes('<div id="root">')], [200, true, true]);
}
{
  const r = await fetch(`${BASE}/archive`);
  const text = await r.text();
  check('C2 GET /archive（前端路由）→ 200 index.html', [r.status, text.includes('<div id="root">')], [200, true]);
}
{
  const r = await fetch(`${BASE}/assets/does-not-exist.js`);
  const text = await r.text();
  check('C3 GET /assets/does-not-exist.js → 404 纯文本，不回退 index.html', [r.status, r.headers.get('content-type')?.includes('text/html'), text.includes('<div id="root">')], [404, false, false]);
}
{
  const r = await fetch(`${BASE}/api/not-exist`);
  check('C4 GET /api/not-exist → 404 JSON', [r.status, r.headers.get('content-type')?.includes('json')], [404, true]);
}
{
  const r = await fetch(`${BASE}/`);
  const text = await r.text();
  check('C5 GET / → 200 index.html', [r.status, text.includes('<div id="root">')], [200, true]);
}

log('');
log(`===== 结果：${failures.length === 0 ? '全部通过' : `${failures.length} 条失败`} (${total - failures.length}/${total}) =====`);
if (failures.length > 0) log(`失败项：${failures.join('；')}`);

fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf8');
process.exitCode = failures.length === 0 ? 0 : 1;
