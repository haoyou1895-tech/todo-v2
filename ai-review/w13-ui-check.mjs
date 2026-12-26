/**
 * W13 浏览器验证脚本（对照 ai-review/evidence/w13-ui-check.txt）
 *
 * 验证对象不是 dev server，而是 npm run build 之后的 dist/ 产物 —— 用 npm run preview 起。
 * 每条断言对应记录里的一句结论，跑一遍就知道「路由有没有真的接对」，
 * 而不是靠肉眼点两下觉得没问题。
 *
 * 用系统已装的 Edge（channel: 'msedge'），不额外下载浏览器。
 */

import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const BASE = 'http://localhost:4173';
const OUT_DIR = path.resolve('ai-review/images');
const EVIDENCE = path.resolve('ai-review/evidence/w13-ui-check.txt');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });

const lines = [];
const failures = [];

function log(msg) {
  console.log(msg);
  lines.push(msg);
}

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n        实际=${JSON.stringify(actual)}\n        预期=${JSON.stringify(expected)}`);
  if (!ok) failures.push(name);
  return ok;
}

function checkTruthy(name, actual) {
  const ok = Boolean(actual);
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}  →  实际=${JSON.stringify(actual)}`);
  if (!ok) failures.push(name);
  return ok;
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({
  viewport: { width: 920, height: 560 },
  deviceScaleFactor: 2,
});

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

const url = () => new URL(page.url()).pathname;
const h1 = () => page.locator('h1').first().innerText();
const activeNav = () => page.evaluate(() => [...document.querySelectorAll('.app-nav__link.is-active')].map((n) => n.textContent?.trim()));
const dataTheme = () => page.evaluate(() => document.documentElement.dataset.theme ?? null);
const itemTexts = () => page.evaluate(() => [...document.querySelectorAll('.todo-list__text')].map((n) => n.textContent));
/** 整页刷新会把 window 上的一切清掉：用它当「有没有整页导航」的探针 */
const plantProbe = () => page.evaluate(() => { window.__spaProbe = 'alive'; });
const readProbe = () => page.evaluate(() => window.__spaProbe ?? null);

const SEED = [
  { id: 1, text: '读完第 13 周课件', completed: true },
  { id: 2, text: '接上 React Router 并跑通构建', completed: false },
];

log('===== W13 路由与工程构建验证（npm run preview，dist 产物）=====');
log('');

// ---------- 场景 A：首页 ----------
log('-- 场景 A：/ 首页');
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.evaluate((seed) => localStorage.setItem('todos', JSON.stringify(seed)), SEED);
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });

check('A1 路径是 /', url(), '/');
check('A2 首页标题', await h1(), 'Todo 列表 · V4.0 RC');
check('A3 导航高亮只有「首页」', await activeNav(), ['首页']);
checkTruthy('A4 首页有进入 Todo 的 Link', await page.locator('a.page-card__cta[href="/todos"]').count() === 1);
await page.screenshot({ path: path.join(OUT_DIR, 'w13-home.png') });
log('     ↑ 图已存 ai-review/images/w13-home.png');

// ---------- 场景 B：点导航进 /todos，验证「不整页刷新」 ----------
log('');
log('-- 场景 B：点导航切页（SPA 导航 vs 整页导航）');
await plantProbe();
await page.locator('.app-nav__link', { hasText: 'Todo 列表' }).click();
await page.waitForURL('**/todos');
check('B1 切到 /todos', url(), '/todos');
check('B2 整页刷新探针仍在（说明是 SPA 导航）', await readProbe(), 'alive');
check('B3 导航高亮切到「Todo 列表」', await activeNav(), ['Todo 列表']);
checkTruthy('B4 Todo 页渲染出来了（.todo-app 存在）', await page.locator('.todo-app').count() === 1);
check('B5 列表数据来自 localStorage', await itemTexts(), ['读完第 13 周课件', '接上 React Router 并跑通构建']);

// 反向对照：用 location.href 跳转 = 整页导航，探针必丢
await page.evaluate(() => { window.__mark = 'before-reload'; window.location.href = '/todos?full=1'; }).catch(() => {});
await page.waitForLoadState('load');
await page.waitForTimeout(600);
const probeAfterFullNav = await page.evaluate(() => ({ probe: window.__spaProbe ?? null, mark: window.__mark ?? null }));
check('B6 对照：location.href 跳转后探针与标记全部丢失（整页刷新清空内存）', probeAfterFullNav, { probe: null, mark: null });
await page.goto(`${BASE}/todos`, { waitUntil: 'networkidle' });

// ---------- 场景 C：切页再回来，数据与主题是否还在 ----------
log('');
log('-- 场景 C：切到首页再回 /todos（组件被卸载后靠 localStorage 恢复）');
await page.locator('.theme-toggle').click(); // 深色
const themeAfterToggle = await dataTheme();
check('C0 点主题按钮后 data-theme', themeAfterToggle, 'dark');

await page.locator('.app-nav__link', { hasText: '首页' }).click();
await page.waitForURL(`${BASE}/`);
check('C1 回到首页', url(), '/');
check('C2 主题跨页保持（首页 hint 也读到了 dark）', await dataTheme(), 'dark');
checkTruthy('C3 首页文案里写着「深色 dark」', (await page.locator('.page-card__theme-hint').innerText()).includes('深色 dark'));
await page.screenshot({ path: path.join(OUT_DIR, 'w13-home-dark.png') });

await page.locator('.app-nav__link', { hasText: 'Todo 列表' }).click();
await page.waitForURL('**/todos');
check('C4 回到 Todo 页，两条任务都还在', await itemTexts(), ['读完第 13 周课件', '接上 React Router 并跑通构建']);
check('C5 主题仍是深色', await dataTheme(), 'dark');
await page.screenshot({ path: path.join(OUT_DIR, 'w13-todos.png') });

// ---------- 场景 D：刷新与前进后退 ----------
log('');
log('-- 场景 D：刷新 / 前进后退');
await page.reload({ waitUntil: 'networkidle' });
check('D1 在 /todos 刷新后仍是 /todos（不是 404、不是首页）', url(), '/todos');
check('D2 刷新后数据仍在', await itemTexts(), ['读完第 13 周课件', '接上 React Router 并跑通构建']);

await page.goBack({ waitUntil: 'networkidle' });
check('D3 后退回到首页', url(), '/');
await page.goForward({ waitUntil: 'networkidle' });
check('D4 前进回到 /todos', url(), '/todos');

// ---------- 场景 E：兜底路由 ----------
log('');
log('-- 场景 E：未知路径');
for (const bad of ['/no-such-page', '/todos/123', '/abc/def']) {
  await page.goto(`${BASE}${bad}`, { waitUntil: 'networkidle' });
  const heading = await page.locator('.page-card__code').innerText().catch(() => '(无)');
  check(`E 未匹配路径 ${bad} → 404 页`, { path: url(), code: heading }, { path: bad, code: '404' });
}
await page.goto(`${BASE}/no-such-page`, { waitUntil: 'networkidle' });
checkTruthy('E4 404 页把当前路径显示出来了', (await page.locator('.page-card__path').innerText()) === '/no-such-page');
await page.screenshot({ path: path.join(OUT_DIR, 'w13-404.png') });

// ---------- 场景 F：原有功能没被路由弄坏 ----------
log('');
log('-- 场景 F：原有 Todo 功能与筛选');
await page.goto(`${BASE}/todos`, { waitUntil: 'networkidle' });
await page.locator('.todo-input-area__input').fill('路由上线后补一条');
await page.locator('.todo-input-area__btn').click();
check('F1 添加任务后列表', await itemTexts(), ['读完第 13 周课件', '接上 React Router 并跑通构建', '路由上线后补一条']);

await page.locator('.todo-filter__btn', { hasText: '未完成' }).click();
check('F2 筛「未完成」只留两条', await itemTexts(), ['接上 React Router 并跑通构建', '路由上线后补一条']);
await page.locator('.todo-filter__btn', { hasText: '全部' }).click();

// 点最后一条（未完成 → 已完成）：加上预置的那条，完成态应该是 2 条
await page.locator('.todo-list__item').last().click();
const doneCount = await page.evaluate(() => document.querySelectorAll('.todo-list__item.done').length);
check('F3 切换完成态生效（完成项 1 → 2）', doneCount, 2);
await page.screenshot({ path: path.join(OUT_DIR, 'w13-todos-active.png') });

// ---------- 场景 G：路由切换确实卸载并重建了页面组件 ----------
log('');
log('-- 场景 G：切页 = 卸载 + 重建（内存状态丢、持久化数据留）');
await page.locator('.todo-input-area__input').fill('这条草稿没提交');
await page.locator('.app-nav__link', { hasText: '首页' }).click();
await page.waitForURL(`${BASE}/`);
await page.locator('.app-nav__link', { hasText: 'Todo 列表' }).click();
await page.waitForURL('**/todos');
check('G1 输入框里未提交的草稿没了（useState 随卸载重置）', await page.locator('.todo-input-area__input').inputValue(), '');
check('G2 已提交的任务还在（靠 localStorage 恢复，不是靠内存）', await itemTexts(), [
  '读完第 13 周课件',
  '接上 React Router 并跑通构建',
  '路由上线后补一条',
]);

// ---------- 收尾：控制台干净 ----------
log('');
check('H1 全程控制台 error 数量', consoleErrors.length, 0);
if (consoleErrors.length > 0) log(`    错误内容：${JSON.stringify(consoleErrors, null, 2)}`);

log('');
log(`===== 结果：${failures.length === 0 ? '全部通过' : `${failures.length} 项失败`} =====`);
if (failures.length > 0) log(`失败项：${failures.join(' / ')}`);

fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf-8');
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
