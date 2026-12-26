/**
 * W15 线上部署验证脚本（对照 ai-review/evidence/w15-deploy-check.txt）
 *
 * 验证目标：公网链接（WorkBuddy 应用发布，Node HTTP 服务）
 *   A 分享链接首访：200，页面加载出 3 条来自线上 /api/todos 的任务 + 统计
 *   B 直接访问 /todos（History Fallback）：200，刷新后仍是同一页（SPA 回退生效）
 *   C 直接访问 /archive（History Fallback）：200，渲染归档演示页
 *   D 直接访问 /api/todos：返回线上 JSON；/api/unknown：JSON 404
 *   E 线上交互：添加 → 出现在列表；刷新后仍在（服务端内存数据，刷新不丢）
 *
 * 注意：WorkBuddy 发布链接需要 ?sharecode= 首访换取会话 cookie，之后同域请求都带 cookie。
 * 跑法：node ai-review/w15-deploy-check.mjs
 */

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.DEPLOY_BASE || 'https://todo-v5-api-59728.app.workbuddy.host';
const SHARE = process.env.DEPLOY_SHARE || 'VF23EDQVD4';
const SHARE_LINK = `${BASE}/?sharecode=${SHARE}`;
const OUT_DIR = path.resolve('ai-review/images');
const EVIDENCE = path.resolve('ai-review/evidence/w15-deploy-check.txt');

fs.mkdirSync(OUT_DIR, { recursive: true });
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

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 920, height: 760 }, deviceScaleFactor: 2 });
const page = await context.newPage();
await page.emulateMedia({ reducedMotion: 'reduce' });

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

const h1 = () => page.locator('h1').first().innerText();
const itemTexts = () => page.evaluate(() => [...document.querySelectorAll('.todo-list__text')].map((n) => n.textContent));
const shot = async (name) => {
  await page.screenshot({ path: path.join(OUT_DIR, name) });
  log(`  截图：ai-review/images/${name}`);
};

try {
  log(`SHARE_LINK = ${SHARE_LINK}`);
  log('');

  // ===== A. 分享链接首访（根路径跑的是 W13 就有的 HomePage，不进 Todo 页） =====
  const resp = await page.goto(SHARE_LINK);
  await page.waitForSelector('.app-nav__link', { timeout: 15000 });
  check('A1 分享链接首访 HTTP 200，首页渲染出 3 个导航入口', [resp?.status(), await page.locator('.app-nav__link').count()], [200, 3]);
  check('A2 根路径是首页（V5.0，不要求接口），可从导航进入 Todo 列表', await h1(), 'Todo 列表 · V5.0');
  await shot('w15-deploy-home.png');

  // ===== B. 直接访问 /todos（History Fallback + 刷新） =====
  const respTodos = await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-list__item', { timeout: 15000 });
  check('B1 直接访问 /todos（History Fallback）HTTP 200，渲染 V5.0 页面而非 404', [respTodos?.status(), await h1(), await page.locator('.todo-state--error').count()], [200, 'Todo 列表 · V5.0', 0]);
  check('B2 列表来自线上 /api/todos（3 条）', await itemTexts(), ['整理 W15 实验报告', '跑一遍 npm run build', '把 V5.0 部署上线']);
  const statsA = (await page.locator('.stats-panel__items').innerText()).replace(/\s+/g, ' ').trim();
  check('B3 线上统计区：共 3 条 / 未完成 2 条 / 已完成 1 条', statsA, '共 3 条 未完成 2 条 已完成 1 条');
  await shot('w15-deploy-todos.png');
  await page.reload();
  await page.waitForSelector('.todo-list__item', { timeout: 15000 });
  check('B4 在 /todos 刷新一次：仍显示「Todo 列表 · V5.0」+ 3 条任务（SPA 回退 + API 都正常）', [await h1(), (await itemTexts()).length], ['Todo 列表 · V5.0', 3]);
  await shot('w15-deploy-todos-direct.png');

  // ===== C. 直接访问 /archive（另一个前端路由） =====
  const respArchive = await page.goto(`${BASE}/archive`);
  await page.waitForSelector('.archive-hint', { timeout: 15000 });
  check('C1 直接访问 /archive：HTTP 200，渲染归档演示页（前端路由正常）', [respArchive?.status(), await h1()], [200, '归档区（演示）· V5.0']);

  // ===== D. 线上接口 =====
  const apiRes = await context.request.get(`${BASE}/api/todos`);
  const apiJson = await apiRes.json();
  check('D1 线上 GET /api/todos：200 + 3 条合法任务', [apiRes.status(), Array.isArray(apiJson), apiJson.length], [200, true, 3]);
  const statsRes = await context.request.get(`${BASE}/api/stats`);
  const statsJson = await statsRes.json();
  check('D2 线上 GET /api/stats：200 + {3,2,1}', [statsRes.status(), statsJson], [200, { total: 3, active: 2, done: 1 }]);
  const missRes = await context.request.get(`${BASE}/api/not-exist`);
  check('D3 线上 GET /api/not-exist：404 JSON（没有落到 index.html）', [missRes.status(), (missRes.headers()['content-type'] ?? '').includes('json')], [404, true]);
  const assetRes = await context.request.get(`${BASE}/assets/missing-file.js`);
  check('D4 线上 GET /assets/missing-file.js：404（静态资源找不到不回退 index.html）', assetRes.status(), 404);

  // ===== E. 线上交互：新增 → 刷新仍在 =====
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-list__item', { timeout: 15000 });
  await page.fill('.todo-input-area__input', '线上验证-部署后新增');
  await page.locator('.todo-input-area__btn').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.todo-list__text')].some((n) => n.textContent === '线上验证-部署后新增'), null, { timeout: 8000 });
  check('E1 线上 POST 成功：列表出现「线上验证-部署后新增」（共 4 条）', (await itemTexts()).length, 4);
  await page.reload();
  await page.waitForSelector('.todo-list__item', { timeout: 15000 });
  const afterReload = await itemTexts();
  check('E2 刷新后新增的任务仍在（服务端内存存储，刷新不丢；localStorage 并未写入）', [afterReload.includes('线上验证-部署后新增'), afterReload.length, await page.evaluate(() => localStorage.getItem('todos'))], [true, 4, null]);
  const statsAfter = (await page.locator('.stats-panel__items').innerText()).replace(/\s+/g, ' ').trim();
  check('E3 统计随新任务更新：共 4 条 / 未完成 3 条 / 已完成 1 条', statsAfter, '共 4 条 未完成 3 条 已完成 1 条');
  // 清理线上验证数据：找到该条并删除（POST 无法撤销，只能删）
  const delBtn = page.locator('.todo-list__item', { hasText: '线上验证-部署后新增' }).locator('.todo-list__del');
  await delBtn.click();
  await page.waitForFunction(() => [...document.querySelectorAll('.todo-list__text')].every((n) => n.textContent !== '线上验证-部署后新增'), null, { timeout: 8000 });
  check('E4 清理验证数据：DELETE 后线上回到 3 条', (await itemTexts()).length, 3);
  const statsFinal = (await page.locator('.stats-panel__items').innerText()).replace(/\s+/g, ' ').trim();
  check('E5 清理后统计回到 {3,2,1}', statsFinal, '共 3 条 未完成 2 条 已完成 1 条');

  check('F1 全程控制台 0 条 error', consoleErrors.length, 0);
} catch (err) {
  failures.push(`脚本异常：${err instanceof Error ? err.message : String(err)}`);
  log(`ERROR 脚本异常：${err instanceof Error ? err.stack : String(err)}`);
}

log('');
log(`===== 结果：${failures.length === 0 ? '全部通过' : `${failures.length} 条失败`} (${total - failures.length}/${total}) =====`);
if (failures.length > 0) log(`失败项：${failures.join('；')}`);

fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf8');
await browser.close();
process.exitCode = failures.length === 0 ? 0 : 1;
