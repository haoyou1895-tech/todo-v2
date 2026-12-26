/**
 * W14 浏览器验证脚本（对照 ai-review/evidence/w14-ui-check.txt）
 *
 * 验证对象不是 dev server，而是 npm run build 之后的 dist/ 产物（npm run preview 起在 4173）。
 * 每条断言对应记录里的一句结论，重点是任务 3 那句：
 * 「两页调用同一个 Hook，是否等于共享同一份 State」—— 答案是「不等于」，这里把它测出来。
 *
 * 用系统已装的 Edge（channel: 'msedge'），不额外下载浏览器。
 */

import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const BASE = 'http://localhost:4173';
const OUT_DIR = path.resolve('ai-review/images');
const EVIDENCE = path.resolve('ai-review/evidence/w14-ui-check.txt');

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

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 920, height: 640 }, deviceScaleFactor: 2 });

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

const pathname = () => new URL(page.url()).pathname;
const h1 = () => page.locator('h1').first().innerText();
const activeNav = () => page.evaluate(() => [...document.querySelectorAll('.app-nav__link.is-active')].map((n) => n.textContent?.trim()));
const itemTexts = () =>
  page.evaluate(() => [...document.querySelectorAll('.todo-list__text')].map((n) => n.textContent));
const editBtnCount = () => page.evaluate(() => document.querySelectorAll('.todo-list__edit').length);

async function addTodo(text) {
  const input = page.locator('.todo-input-area__input');
  await input.fill(text);
  await page.locator('.todo-input-area__btn').click();
  await page.waitForFunction((t) => [...document.querySelectorAll('.todo-list__text')].some((n) => n.textContent === t), text);
}

async function goto(p, selector) {
  await page.goto(`${BASE}${p}`);
  await page.waitForSelector(selector);
}

// ============ A. 干净起点 ============
await goto('/todos', '.todo-input-area__input');
await page.evaluate(() => localStorage.removeItem('todos'));
await page.reload();
await page.waitForSelector('.todo-input-area__input');
check('A1 清空 localStorage 后 /todos 列表为空', await itemTexts(), []);

// ============ B. 导航与路由 ============
const navTexts = await page.evaluate(() => [...document.querySelectorAll('.app-nav__link')].map((n) => n.textContent?.trim()));
check('B1 导航有三个入口', navTexts, ['首页', 'Todo 列表', '归档区']);
check('B2 /todos 页面标题', await h1(), 'Todo 列表 · V4.0');
await page.locator('.app-nav__link', { hasText: '归档区' }).click();
await page.waitForSelector('.archive-hint');
check('B3 点导航进 /archive，URL 正确', pathname(), '/archive');
check('B4 /archive 页面标题', await h1(), '归档区（演示）· V4.0');
check('B5 /archive 导航高亮只有「归档区」', await activeNav(), ['归档区']);

// ============ C. 状态独立（本周核心） ============
await goto('/todos', '.todo-input-area__input');
await addTodo('任务A-写周报');
check('C1 TodoPage 加「任务A」后本页可见', await itemTexts(), ['任务A-写周报']);

await goto('/archive', '.archive-hint');
check('C2 切到 ArchivePage：看不到 Todo 页的任务A（状态独立）', await itemTexts(), []);

await addTodo('任务B-归档一条');
check('C3 ArchivePage 加「任务B」后本页可见', await itemTexts(), ['任务B-归档一条']);
check('C4 ArchivePage 不渲染「改」按钮（onEdit 可选生效）', await editBtnCount(), 0);
await page.waitForTimeout(400); // 等导航高亮的 0.2s 过渡走完，避免截到半深不深的中间态
await page.screenshot({ path: path.join(OUT_DIR, 'w14-archive.png'), fullPage: false });

await page.locator('.app-nav__link', { hasText: 'Todo 列表' }).click();
await page.waitForSelector('.todo-list__text');
check('C5 回到 TodoPage：只有任务A，没有任务B', await itemTexts(), ['任务A-写周报']);
check('C6 TodoPage 有「改」按钮（传了 onEdit）', await editBtnCount(), 1);
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT_DIR, 'w14-todos.png'), fullPage: false });

// ============ D. 持久化 vs 纯内存 ============
await page.locator('.todo-list__item').first().click(); // 顺手标成完成态，截图里有区分度
await page.waitForTimeout(150);
await page.reload();
await page.waitForSelector('.todo-list__text');
check('D1 刷新 /todos：任务A 仍在（localStorage 持久化）', await itemTexts(), ['任务A-写周报']);
check('D2 刷新 /todos：完成态也恢复了', await page.evaluate(() => document.querySelectorAll('.todo-list__item.done').length), 1);

await goto('/archive', '.archive-hint');
check('D3 刷新 /archive：任务B 消失（纯内存，无持久化）', await itemTexts(), []);
check('D4 并且 Todo 页的任务A 也没漏到这一页', await page.evaluate(() => document.querySelectorAll('.todo-list__text').length), 0);

// ============ E. 原有功能没被改坏 ============
await goto('/todos', '.todo-input-area__input');
await addTodo('任务C-第三条');
check('E1 现有数据仍在', await itemTexts(), ['任务A-写周报', '任务C-第三条']);

await page.locator('.todo-filter__btn', { hasText: '未完成' }).click();
check('E2 筛选「未完成」只剩 C', await itemTexts(), ['任务C-第三条']);
await page.locator('.todo-filter__btn', { hasText: '已完成' }).click();
check('E3 筛选「已完成」只剩 A', await itemTexts(), ['任务A-写周报']);
await page.locator('.todo-filter__btn', { hasText: '全部' }).click();

await page.locator('.todo-list__del').first().click();
await page.waitForTimeout(150);
check('E4 删除第一条后只剩 C', await itemTexts(), ['任务C-第三条']);

// ============ F. 三页导航回归 ============
await page.locator('.app-nav__link', { hasText: '首页' }).click();
await page.waitForSelector('.page-card__title');
check('F1 首页可回', pathname(), '/');
check('F2 首页高亮只有「首页」（end 生效）', await activeNav(), ['首页']);

await goto('/no-such-page', '.page-card__code');
check('F3 未知路径仍走 404 兜底', await page.locator('.page-card__code').innerText(), '404');

// ============ G. 控制台 ============
check('G1 全程控制台 error 条数', consoleErrors, []);

await browser.close();

log(`\n结果：${failures.length === 0 ? '全部通过' : `${failures.length} 条失败`}${failures.length ? ' —— ' + failures.join('；') : ''}`);
fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf8');
console.log(`\n已写入 ${EVIDENCE}`);
