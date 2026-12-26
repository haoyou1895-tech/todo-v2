/**
 * W12 浏览器验证脚本（对照 ai-review/evidence/w12-ui-check.txt）
 *
 * 只做一件事：把「主题切换 + 持久化 + 不覆盖既有数据」这三条结论，
 * 变成一串能重复跑的断言。手点一次只能证明这次是对的，脚本能证明每次改完还是对的。
 *
 * 用系统已装的 Edge（channel: 'msedge'），不下载 Playwright 自带浏览器：
 * 省 100+ MB 的下载，也避免「驱动里的浏览器」和「我看到的浏览器」不是同一个。
 */

import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const URL = 'http://localhost:5175/';
const OUT_DIR = path.resolve('ai-review/images');
const EVIDENCE = path.resolve('ai-review/evidence/w12-ui-check.txt');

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
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}  →  实际=${JSON.stringify(actual)}  预期=${JSON.stringify(expected)}`);
  if (!ok) failures.push(name);
}

function checkTruthy(name, actual) {
  const ok = Boolean(actual);
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}  →  实际=${JSON.stringify(actual)}`);
  if (!ok) failures.push(name);
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({
  viewport: { width: 920, height: 500 },
  deviceScaleFactor: 2,
});

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const dataTheme = () => page.evaluate(() => document.documentElement.dataset.theme ?? null);
const storedTheme = () => page.evaluate(() => localStorage.getItem('theme'));
const listTexts = () => page.evaluate(() => [...document.querySelectorAll('.todo-list__text')].map((n) => n.textContent));

/** 清空存储 + 指定系统配色 + 重新加载：每次都从「干净起点」开始 */
async function reset({ colorScheme, keepTodos = false }) {
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
  await page.goto(URL);
  await page.evaluate((keep) => {
    localStorage.removeItem('theme');
    if (!keep) localStorage.removeItem('todos');
  }, keepTodos);
  await page.reload();
  await page.waitForSelector('.todo-app');
}

log('=== W12 UI 行为验证（Edge + playwright-core，viewport 920x500 @2x）===');

// ---------- A. 无记录时跟随系统：系统浅色 → light ----------
await reset({ colorScheme: 'light' });
check('A1 无存储记录 + 系统浅色：html[data-theme]', await dataTheme(), 'light');
check('A2 浅色主题下 body 背景', await bg(), 'rgb(245, 246, 248)');

// ---------- B. 录入两条任务，切一条完成，截 light ----------
await page.fill('.todo-input-area__input', '写 W12 协作记录');
await page.press('.todo-input-area__input', 'Enter');
await page.fill('.todo-input-area__input', '验证主题持久化');
await page.press('.todo-input-area__input', 'Enter');
await page.click('.todo-list__item:first-child .todo-list__text');
check('B1 列表渲染两条任务', await listTexts(), ['写 W12 协作记录', '验证主题持久化']);
check(
  'B2 第一条已完成（删除线）',
  await page.evaluate(() => getComputedStyle(document.querySelector('.todo-list__item:first-child .todo-list__text')).textDecorationLine),
  'line-through',
);
check('B3 写入后 todos 已落盘', await page.evaluate(() => JSON.parse(localStorage.getItem('todos')).length), 2);
await page.screenshot({ path: path.join(OUT_DIR, 'w12-light.png') });
log('截图：ai-review/images/w12-light.png');

// ---------- C. 点切换按钮 → dark ----------
await page.click('.theme-toggle');
check('C1 切换后 html[data-theme]', await dataTheme(), 'dark');
check('C2 深色主题下 body 背景', await bg(), 'rgb(20, 22, 26)');
check('C3 切换后 localStorage.theme', await storedTheme(), 'dark');
check('C4 按钮 aria-pressed（深色=true）', await page.getAttribute('.theme-toggle', 'aria-pressed'), 'true');
check('C5 按钮文案随主题变（切到浅色）', (await page.textContent('.theme-toggle')).trim(), '☀️ 切到浅色');
check('C6 页面上 Context 提示文案', (await page.textContent('.todo-app__theme-hint')).includes('深色 dark'), true);
check('C7 切主题不影响 todos', await listTexts(), ['写 W12 协作记录', '验证主题持久化']);
await page.screenshot({ path: path.join(OUT_DIR, 'w12-dark.png') });
log('截图：ai-review/images/w12-dark.png');

// ---------- D. 刷新后主题与数据都还在 ----------
await page.reload();
await page.waitForSelector('.todo-app');
check('D1 刷新后仍是 dark（持久化生效）', await dataTheme(), 'dark');
check('D2 刷新后任务还在', await listTexts(), ['写 W12 协作记录', '验证主题持久化']);
check('D3 刷新后完成态还在', await page.evaluate(() => JSON.parse(localStorage.getItem('todos'))[0].completed), true);
await page.screenshot({ path: path.join(OUT_DIR, 'w12-persist.png') });
log('截图：ai-review/images/w12-persist.png');

// ---------- E. 无记录 + 系统深色 → 跟随 dark（首屏不白闪） ----------
await reset({ colorScheme: 'dark' });
check('E1 无存储记录 + 系统深色：初始就是 dark', await dataTheme(), 'dark');

// ---------- F. Todos 存了「合法 JSON 但不是数组」：不白屏、不抛错 ----------
for (const [label, raw] of [
  ['对象', '{"a":1}'],
  ['数字', '123'],
  ['字符串', '"todo"'],
  ['字面量 null', 'null'],
  ['损坏 JSON', '{坏数据'],
]) {
  await page.evaluate((value) => localStorage.setItem('todos', value), raw);
  await page.reload();
  await page.waitForSelector('.todo-app');
  const empty = await page.textContent('.todo-list__empty');
  check(`F 脏数据(${label}) → 回退空列表提示`, empty.trim(), '暂无待办，添加一条吧');
}

// ---------- G. 预先写入的 todos 不会被首屏覆盖（本周最关键的验证） ----------
await page.evaluate(() => {
  localStorage.setItem('todos', JSON.stringify([{ id: 1, text: '测试任务', completed: false }]));
  localStorage.setItem('theme', 'light');
});
await page.reload();
await page.waitForSelector('.todo-app');
check('G1 首屏读到了预置数据', await listTexts(), ['测试任务']);
check(
  'G2 首屏之后 localStorage 没被覆盖成空数组',
  await page.evaluate(() => localStorage.getItem('todos')),
  JSON.stringify([{ id: 1, text: '测试任务', completed: false }]),
);
check('G3 主题也按预置值渲染（light）', await dataTheme(), 'light');
await page.screenshot({ path: path.join(OUT_DIR, 'w12-no-overwrite.png') });
log('截图：ai-review/images/w12-no-overwrite.png');

// ---------- H. 控制台干净 ----------
check('H1 控制台 error 数量', consoleErrors.length, 0);

log('');
log(`=== 结果：${failures.length === 0 ? '全部通过' : `失败 ${failures.length} 项：${failures.join('、')}`} ===`);

await browser.close();
fs.writeFileSync(EVIDENCE, lines.join('\n'), 'utf8');
console.log(`\n证据已写入 ${EVIDENCE}`);
process.exit(failures.length === 0 ? 0 : 1);
