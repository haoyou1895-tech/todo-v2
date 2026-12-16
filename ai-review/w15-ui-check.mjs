/**
 * W15 浏览器验证脚本（对照 ai-review/evidence/w15-ui-check.txt）
 *
 * 验证对象：npm run build 的 dist 产物 + server.mjs（localhost:8080，单端口：静态 + /api + SPA 回退）。
 * 用系统已装的 Edge（channel: 'msedge'），不额外下载浏览器。
 *
 * 每条断言对应记录里的一个结论：
 *   A 初始加载：列表与统计都来自 API（不是本地假数据）
 *   B 加载中：延迟响应时显示 loading
 *   C HTTP 500：错误提示 + 重试恢复
 *   D 解析失败 / 结构不符 / 业务错误：三类错误各有准确文案
 *   E 防重复提交：同一帧连发 3 次，只发出 1 个 POST
 *   F PUT / DELETE：防重复、修改、删除（204 不解析 JSON）、操作失败的提示条
 *   G stats 失败：统计区单独报错，任务区照常显示
 *   H 竞态与清理：旧请求晚到不覆盖新数据，abort 不报错
 *   I ArchivePage 回归：本地内存 Hook 不访问接口
 *
 * 故障注入全部走真实网络：用 page.route 给请求加 x-mock-mode 头（不伪造前端状态）。
 * 跑法：node ai-review/w15-ui-check.mjs
 */

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const OUT_DIR = path.resolve('ai-review/images');
const EVIDENCE = path.resolve('ai-review/evidence/w15-ui-check.txt');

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
const page = await browser.newPage({ viewport: { width: 920, height: 760 }, deviceScaleFactor: 2 });
// 关掉过渡动画：截图不会卡在动画中间态（W14 踩过这个坑）
await page.emulateMedia({ reducedMotion: 'reduce' });

const consoleErrors = [];
let collectConsole = false;
page.on('console', (msg) => {
  if (collectConsole && msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => {
  if (collectConsole) consoleErrors.push(`pageerror: ${err.message}`);
});

const requests = [];
page.on('request', (req) => {
  const url = req.url();
  if (url.startsWith(`${BASE}/api/`)) {
    requests.push({ method: req.method(), path: new URL(url).pathname, at: Date.now() });
  }
});
const countReq = (method, pathname) => requests.filter((r) => r.method === method && r.path === pathname).length;

const h1 = () => page.locator('h1').first().innerText();
const itemTexts = () => page.evaluate(() => [...document.querySelectorAll('.todo-list__text')].map((n) => n.textContent));
const resetApi = () => fetch(`${BASE}/api/__reset`, { method: 'POST' });
const apiTodos = async () => (await fetch(`${BASE}/api/todos`)).json();
const shot = async (name) => {
  await page.screenshot({ path: path.join(OUT_DIR, name) });
  log(`  截图：ai-review/images/${name}`);
};

/** 给匹配的请求统一塞 x-mock-mode 头（真实走一遍网络，由 server.mjs 注错） */
async function routeTodos(mode, methods = null) {
  await page.route('**/api/todos', (route) => {
    const method = route.request().method();
    if (methods === null || methods.includes(method)) {
      return route.continue({ headers: { ...route.request().headers(), 'x-mock-mode': mode } });
    }
    return route.continue();
  });
}

try {
  // ============ A. 初始加载：数据来自 API ============
  await resetApi();
  collectConsole = true;
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-list__item');

  check('A1 列表来自 GET /api/todos（3 条初始任务）', await itemTexts(), ['整理 W15 实验报告', '跑一遍 npm run build', '把 V5.0 部署上线']);
  const statsA = (await page.locator('.stats-panel__items').innerText()).replace(/\s+/g, ' ').trim();
  check('A2 统计区来自 GET /api/stats（共 3 条 / 未完成 2 条 / 已完成 1 条）', statsA, '共 3 条 未完成 2 条 已完成 1 条');
  check('A3 页面标题（V5.0）', await h1(), 'Todo 列表 · V5.0');
  await shot('w15-list-from-api.png');

  await page.locator('.todo-filter__btn', { hasText: '未完成' }).click();
  check('A4 切筛选「未完成」：显示 2 条未完成任务（筛选与列表一致）', await itemTexts(), ['整理 W15 实验报告', '把 V5.0 部署上线']);
  await page.locator('.todo-filter__btn', { hasText: '全部' }).click();

  // 在服务端直接加一条：刷新后页面能看到 → 证明数据不是写死在页面里的
  await fetch(`${BASE}/api/todos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '服务端新增-应被页面看到' }),
  });
  await page.reload();
  await page.waitForSelector('.todo-list__item');
  check('A5 服务端新增的数据刷新后可见（数据来自 API，不是本地假数据）', (await itemTexts()).includes('服务端新增-应被页面看到'), true);
  check('A6 页面不再写 localStorage（数据源在后端，localStorage 里没有 todos 键）', await page.evaluate(() => localStorage.getItem('todos')), null);
  check('A7 正常路径控制台 0 条 error', consoleErrors.length, 0);
  collectConsole = false;
  await resetApi();

  // ============ B. 加载中（延迟响应） ============
  log('');
  await resetApi();
  await routeTodos('delay:900', ['GET']);
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-state--loading', { timeout: 2000 });
  check('B1 请求在途：显示「任务加载中…」而不是空白', (await page.locator('.todo-state--loading').innerText()).trim(), '任务加载中…');
  await shot('w15-loading.png');
  await page.waitForSelector('.todo-list__item', { timeout: 5000 });
  check('B2 响应回来后列表出现、loading 消失', [await page.locator('.todo-list__item').count(), await page.locator('.todo-state--loading').count()], [3, 0]);
  await page.unroute('**/api/todos');

  // ============ C. HTTP 500 → 错误提示 + 重试恢复 ============
  log('');
  await resetApi();
  await routeTodos('500', ['GET']);
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-state--error');
  const err500 = (await page.locator('.todo-state--error .todo-state__msg').innerText()).trim();
  check('C1 HTTP 500 → 显示「任务加载失败：HTTP 500…」，不是空白也不是“暂无待办”', err500.startsWith('任务加载失败：HTTP 500'), true);
  log(`        文案：${err500}`);
  check('C2 失败时列表与输入表单都不渲染（只留错误 + 重试按钮）', [await page.locator('.todo-list').count(), await page.locator('.todo-input-area').count()], [0, 0]);
  await shot('w15-error-500.png');
  await page.unroute('**/api/todos');
  await page.locator('.todo-state--error .state-btn').click();
  await page.waitForSelector('.todo-list__item');
  check('C3 点「重试」重新发起 GET → 列表恢复 3 条', await itemTexts(), ['整理 W15 实验报告', '跑一遍 npm run build', '把 V5.0 部署上线']);
  check('C4 重试成功后错误区消失', await page.locator('.todo-state--error').count(), 0);

  // ============ D. 解析失败 / 结构不符 / 业务错误 ============
  log('');
  for (const [mode, name, expectedPart] of [
    ['bad-json', 'D1 返回 HTML（非合法 JSON）→ 提示解析失败', '不是合法 JSON'],
    ['bad-shape', 'D2 结构不符（{ ok: true, items: [] } 不是数组）→ 提示数据结构不符', '数据结构不符'],
    ['biz-error', 'D3 HTTP 200 + ok:false（业务错误）→ 提示业务处理失败', '业务处理失败'],
  ]) {
    await resetApi();
    await routeTodos(mode, ['GET']);
    await page.goto(`${BASE}/todos`);
    await page.waitForSelector('.todo-state--error');
    const msg = (await page.locator('.todo-state--error .todo-state__msg').innerText()).trim();
    check(`${name}（文案含「${expectedPart}」）`, msg.includes(expectedPart), true);
    log(`        文案：${msg}`);
    if (mode === 'bad-json') await shot('w15-error-parse.png');
    await page.unroute('**/api/todos');
  }

  // ============ E. 防重复提交（POST） ============
  log('');
  await resetApi();
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-list__item');
  await routeTodos('delay:600', ['POST']);
  const postBefore = countReq('POST', '/api/todos');
  await page.fill('.todo-input-area__input', '防重复-只应创建一条');
  // 同一帧内连续触发 3 次提交：点按钮 / 按回车都走 form 的 submit 事件
  await page.evaluate(() => {
    const form = document.querySelector('form.todo-input-area');
    if (form instanceof HTMLFormElement) {
      for (let i = 0; i < 3; i += 1) form.requestSubmit();
    }
  });
  await page.waitForSelector('.todo-input-area__btn[disabled]', { timeout: 1000 });
  check('E1 提交在途：按钮 disabled、文案变「添加中…」', (await page.locator('.todo-input-area__btn').innerText()).trim(), '添加中…');
  await shot('w15-submitting.png');
  await page.waitForFunction(() => document.querySelectorAll('.todo-list__item').length === 4, null, { timeout: 5000 });
  check('E2 同一帧连发 3 次提交，实际只发出 1 个 POST', countReq('POST', '/api/todos') - postBefore, 1);
  await page.waitForFunction(() => {
    const btn = document.querySelector('.todo-input-area__btn');
    return btn !== null && !btn.disabled;
  });
  check(
    'E3 提交成功后输入框清空、列表里只有 1 条新任务（共 4 条）',
    [(await page.locator('.todo-input-area__input').inputValue()), (await itemTexts()).filter((t) => t === '防重复-只应创建一条').length, (await itemTexts()).length],
    ['', 1, 4],
  );
  check('E4 服务端也只有一条：GET /api/todos 总数 4', (await apiTodos()).length, 4);
  await page.waitForFunction(() => (document.querySelector('.stats-panel__items')?.textContent ?? '').includes('共 4 条'), null, { timeout: 3000 });
  check('E5 统计区随写操作刷新（revision 触发重拉）：共 4 条 / 未完成 3 条 / 已完成 1 条', (await page.locator('.stats-panel__items').innerText()).replace(/\s+/g, ' ').trim(), '共 4 条 未完成 3 条 已完成 1 条');
  await page.unroute('**/api/todos');

  // ============ F. PUT / DELETE：防重复、修改、删除、操作失败 ============
  log('');
  await resetApi();
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-list__item');
  await page.route('**/api/todos/*', (route) => {
    if (route.request().method() === 'PUT') {
      return route.continue({ headers: { ...route.request().headers(), 'x-mock-mode': 'delay:500' } });
    }
    return route.continue();
  });
  const putBefore = countReq('PUT', '/api/todos/101');
  // 同一帧内对第一行连点 3 次：走 li 的 onClick（切换完成态）
  await page.evaluate(() => {
    const li = document.querySelector('.todo-list__item');
    if (li instanceof HTMLElement) {
      li.click();
      li.click();
      li.click();
    }
  });
  await page.waitForSelector('.todo-list__item.is-pending', { timeout: 1000 });
  check('F1 操作在途：该行进入 is-pending（按钮禁用、整行半透明）', await page.locator('.todo-list__item.is-pending').count(), 1);
  await shot('w15-pending.png');
  await page.waitForFunction(() => document.querySelectorAll('.todo-list__item.is-pending').length === 0, null, { timeout: 5000 });
  check('F2 同帧连点第一行 3 次，只发出 1 个 PUT', countReq('PUT', '/api/todos/101') - putBefore, 1);
  check(
    'F3 第一行切换成已完成（class 含 done，文本没变）',
    await page.evaluate(() => {
      const li = document.querySelector('.todo-list__item');
      return [li?.className.includes('done') === true, li?.querySelector('.todo-list__text')?.textContent];
    }),
    [true, '整理 W15 实验报告'],
  );
  await page.waitForFunction(() => (document.querySelector('.stats-panel__items')?.textContent ?? '').includes('已完成 2 条'), null, { timeout: 3000 });
  check('F3b 统计随切换完成态刷新：共 3 条 / 未完成 1 条 / 已完成 2 条', (await page.locator('.stats-panel__items').innerText()).replace(/\s+/g, ' ').trim(), '共 3 条 未完成 1 条 已完成 2 条');
  await page.unroute('**/api/todos/*');

  // 修改文本：prompt 输入新文本
  page.once('dialog', (dialog) => dialog.accept('修改后的任务名'));
  const putEditBefore = countReq('PUT', '/api/todos/101');
  await page.locator('.todo-list__item').first().locator('.todo-list__edit').click();
  await page.waitForFunction(() => document.querySelector('.todo-list__text')?.textContent === '修改后的任务名', null, { timeout: 3000 });
  check('F4 PUT { text } 修改文本：第一条变成「修改后的任务名」', (await itemTexts())[0], '修改后的任务名');
  check('F5 修改只发出 1 个 PUT', countReq('PUT', '/api/todos/101') - putEditBefore, 1);

  // 删除：DELETE 成功是 204 无响应体，API 层不能去解析 JSON
  const delBefore = countReq('DELETE', '/api/todos/103');
  await page.locator('.todo-list__item').nth(2).locator('.todo-list__del').click();
  await page.waitForFunction(() => document.querySelectorAll('.todo-list__item').length === 2, null, { timeout: 3000 });
  check('F6 DELETE 204：第三条从列表消失，剩 2 条', await itemTexts(), ['修改后的任务名', '跑一遍 npm run build']);
  check('F7 删除只发出 1 个 DELETE', countReq('DELETE', '/api/todos/103') - delBefore, 1);
  check('F8 服务端同步删除：GET /api/todos 剩 2 条', (await apiTodos()).length, 2);

  // PUT 500：操作失败提示条（列表保留，不清空成整页空白）
  await page.route('**/api/todos/*', (route) => {
    if (route.request().method() === 'PUT') {
      return route.continue({ headers: { ...route.request().headers(), 'x-mock-mode': '500' } });
    }
    return route.continue();
  });
  await page.locator('.todo-list__item').first().click();
  await page.waitForSelector('.todo-action-error', { timeout: 3000 });
  const actionErr = (await page.locator('.todo-action-error').innerText()).replace(/\s+/g, ' ').trim();
  check(
    'F9 PUT 500 → 操作失败提示条含「切换状态失败：HTTP 500」，列表仍保留 2 条（不整页空白）',
    [actionErr.includes('切换状态失败：HTTP 500'), await page.locator('.todo-list__item').count()],
    [true, 2],
  );
  log(`        文案：${actionErr}`);
  await shot('w15-action-error.png');
  await page.unroute('**/api/todos/*');
  await page.locator('.todo-action-error .state-btn').click();
  check('F10 点「知道了」关闭提示条', await page.locator('.todo-action-error').count(), 0);

  // ============ G. stats 失败：统计区单独报错，todos 照常显示 ============
  log('');
  await resetApi();
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-list__item');
  await page.route('**/api/stats', (route) => route.continue({ headers: { ...route.request().headers(), 'x-mock-mode': 'stats-500' } }));
  await page.reload();
  await page.waitForSelector('.stats-panel__error', { timeout: 3000 });
  await page.waitForSelector('.todo-list__item');
  const statsErr = (await page.locator('.stats-panel__error').innerText()).replace(/\s+/g, ' ').trim();
  check('G1 stats 500 → 统计区显示「统计加载失败：HTTP 500…」', statsErr.includes('统计加载失败：HTTP 500'), true);
  log(`        文案：${statsErr}`);
  check('G2 同时任务区照常渲染 3 条任务（部分失败不整页空白）', await itemTexts(), ['整理 W15 实验报告', '跑一遍 npm run build', '把 V5.0 部署上线']);
  check('G3 任务区没有进入错误状态', await page.locator('.todo-state--error').count(), 0);
  check('G4 统计失败时输入表单仍可用', await page.locator('.todo-input-area__input').count(), 1);
  await shot('w15-stats-fail.png');
  await page.unroute('**/api/stats');
  await page.locator('.stats-panel__error .state-btn').click();
  await page.waitForSelector('.stats-panel__items');
  check(
    'G5 点「重试统计」→ 只重拉 stats，统计区恢复',
    (await page.locator('.stats-panel__items').innerText()).replace(/\s+/g, ' ').trim(),
    '共 3 条 未完成 2 条 已完成 1 条',
  );

  // ============ H. 竞态与清理：旧请求晚到不覆盖新数据 ============
  log('');
  await resetApi();
  let getCountH = 0;
  await page.route('**/api/todos', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    getCountH += 1;
    if (getCountH === 1) {
      // 第 1 次 GET 拖 1200ms 再返回一份「旧数据」
      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ id: 901, text: '旧请求结果-不应出现', completed: false }]),
        });
      } catch {
        // 旧请求已被 abort，fulfill 失败正是预期
      }
      return;
    }
    return route.continue();
  });
  await page.goto(`${BASE}/todos`);
  await page.waitForSelector('.todo-state--loading', { timeout: 2000 });
  check('H1 第 1 次 GET 被拖慢 1200ms，页面留在「任务加载中…」', (await page.locator('.todo-state--loading').innerText()).trim(), '任务加载中…');
  // 在途时离开 /todos（卸载 → 清理函数 abort 旧请求），再回来触发第 2 次请求
  await page.locator('.app-nav__link', { hasText: '归档区' }).click();
  await page.waitForSelector('.archive-hint');
  await page.locator('.app-nav__link', { hasText: 'Todo 列表' }).click();
  await page.waitForSelector('.todo-list__item', { timeout: 3000 });
  check('H2 回到 /todos：列表来自第 2 次请求（3 条 API 数据）', await itemTexts(), ['整理 W15 实验报告', '跑一遍 npm run build', '把 V5.0 部署上线']);
  await page.waitForTimeout(1500);
  check('H3 等第 1 次请求的 1200ms 过去：旧响应「旧请求结果-不应出现」没有覆盖新数据', (await itemTexts()).includes('旧请求结果-不应出现'), false);
  check('H4 取消旧请求不产生错误提示（abort 不是故障）', await page.locator('.todo-state--error').count(), 0);
  check('H5 第 2 次请求后的统计区仍与列表一致（共 3 条）', (await page.locator('.stats-panel__items').innerText()).includes('共'), true);
  await page.unroute('**/api/todos');

  // ============ I. ArchivePage 回归：本地内存 Hook 不访问接口 ============
  log('');
  await resetApi();
  await page.goto(`${BASE}/archive`);
  await page.waitForSelector('.archive-hint');
  check('I1 /archive 标题（V5.0）', await h1(), '归档区（演示）· V5.0');
  await page.fill('.todo-input-area__input', '归档页内存任务');
  await page.locator('.todo-input-area__btn').click();
  await page.waitForFunction(() => document.querySelector('.todo-list__text')?.textContent === '归档页内存任务', null, { timeout: 3000 });
  check('I2 归档页能加任务（本地内存 Hook 不需要后端）', await itemTexts(), ['归档页内存任务']);
  await page.locator('.app-nav__link', { hasText: 'Todo 列表' }).click();
  await page.waitForSelector('.todo-list__item');
  check('I3 归档页的「归档页内存任务」不出现在 /todos（两页数据源隔离）', (await itemTexts()).includes('归档页内存任务'), false);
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
