/**
 * W14 重渲染实验脚本（对照 ai-review/evidence/w14-render-*.txt）
 *
 * 目的：把「输入框打字到底重渲染了几次」变成一个数字，而不是一句感觉。
 * 做法：TodoPage / TodoForm / TodoItem 三处各插一条 console.log，
 * 用真实浏览器（系统自带 Edge）在输入框里逐字符打字，然后数日志条数。
 *
 * 三个阶段：
 *   baseline  —— 输入框自己持有 State（本周最终形态），打字应该只渲染 TodoForm
 *   lifted    —— 把输入 State 提到页面 + 传内联箭头函数，memo 失效（反例）
 *   optimized —— 状态仍由页面持有，但回调引用稳定 + memo 生效
 *
 * 用法：node ai-review/w14-render-check.mjs <phase>
 * 前置：npm run build && npm run preview（http://localhost:4173）
 */

import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const PHASE = process.argv[2] ?? 'baseline';
const BASE = 'http://localhost:4173';
const EVIDENCE = path.resolve(`ai-review/evidence/w14-render-${PHASE}.txt`);

fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });

const lines = [];
function log(msg) {
  console.log(msg);
  lines.push(msg);
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 920, height: 620 }, deviceScaleFactor: 2 });

/** 页面产生的 [render] 日志都收进这个数组，按需清空 */
let buffer = [];
page.on('console', (msg) => {
  const text = msg.text();
  if (text.includes('[render]')) buffer.push(text);
});
page.on('pageerror', (err) => buffer.push(`pageerror: ${err.message}`));

function count(kind) {
  return buffer.filter((t) => t.startsWith(`[render] ${kind}`)).length;
}

function summary(title) {
  log(`\n--- ${title} ---`);
  log(`[render] TodoPage  ${count('TodoPage')} 次`);
  log(`[render] TodoForm  ${count('TodoForm')} 次`);
  log(`[render] TodoItem  ${count('TodoItem')} 次`);
  if (buffer.length > 0) {
    log('原始日志（最多 24 条）：');
    for (const line of buffer.slice(0, 24)) log(`  ${line}`);
  } else {
    log('原始日志：（空 —— 这段时间内一个组件都没有重渲染）');
  }
  buffer = [];
}

log(`phase = ${PHASE}`);
log(`验证对象 = npm run build 之后的 dist/ 产物（npm run preview，${BASE}）`);

// 干净起点：清掉 localStorage 里的历史任务，避免上一周的 3 条数据干扰计数
await page.goto(`${BASE}/todos`);
await page.evaluate(() => localStorage.removeItem('todos'));
await page.reload();
await page.waitForSelector('.todo-input-area__input');

// 造 3 条任务，让列表里有 3 个 TodoItem —— 重渲染次数才有放大效应
const input = page.locator('.todo-input-area__input');
for (const text of ['写周报', '交作业', '跑步']) {
  await input.fill(text);
  await page.locator('.todo-input-area__btn').click();
}
await page.waitForFunction(() => document.querySelectorAll('.todo-list__item').length === 3);
buffer = [];

log(`\n列表已存在 3 条任务：${JSON.stringify(await page.locator('.todo-list__text').allInnerTexts())}`);

// ---------- 场景 1：在输入框里逐字符打 5 个字符 ----------
await input.click();
await input.pressSequentially('hello', { delay: 40 });
await page.waitForTimeout(200);
summary('场景 1：输入框打字 5 个字符（每打一个字触发一次 setState）');

// ---------- 场景 2：点第一条任务切换完成态 ----------
await page.locator('.todo-list__item').first().click();
await page.waitForTimeout(200);
summary('场景 2：点击第 1 条任务切换完成态（State 真的变了，必须重渲染）');

// ---------- 场景 3：新增一条任务 ----------
await input.fill('新增一条');
await page.locator('.todo-input-area__btn').click();
await page.waitForTimeout(200);
summary('场景 3：新增 1 条任务（列表从 3 条变 4 条）');

await page.screenshot({ path: path.resolve(`ai-review/images/w14-render-${PHASE}.png`), fullPage: false });

await browser.close();
fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf8');
console.log(`\n已写入 ${EVIDENCE}`);
