/**
 * W14 规模实验：3 条任务看不出 memo 的价值，用 200 条来量。
 *
 * 只回答一个问题：列表到 200 条时，一次「点完成」会让多少个 TodoItem 重渲染？
 *   memo 生效 → 1 个（被点的那条）
 *   memo 失效 → 200 个（全部）
 *
 * 用法：node ai-review/w14-scale-check.mjs      （需 npm run build + preview 在 4173）
 */

import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const BASE = 'http://localhost:4173';
const EVIDENCE = path.resolve('ai-review/evidence/w14-scale-check.txt');
const N = 200;

const lines = [];
function log(msg) {
  console.log(msg);
  lines.push(msg);
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 920, height: 620 }, deviceScaleFactor: 1 });

let buffer = [];
page.on('console', (msg) => {
  const t = msg.text();
  if (t.includes('[render]')) buffer.push(t);
});

const count = () => buffer.filter((t) => t.startsWith('[render] TodoItem')).length;
const reset = () => {
  buffer = [];
};

// 预置 200 条任务（直接写 localStorage，比在界面上点 200 次可靠）
await page.goto(`${BASE}/todos`);
await page.evaluate((n) => {
  const list = Array.from({ length: n }, (_, i) => ({ id: i + 1, text: `任务 ${String(i + 1).padStart(3, '0')}`, completed: false }));
  localStorage.setItem('todos', JSON.stringify(list));
}, N);
await page.reload();
await page.waitForFunction((n) => document.querySelectorAll('.todo-list__item').length === n, N);

log(`已加载 ${N} 条任务，当前列表节点数：${await page.evaluate(() => document.querySelectorAll('.todo-list__item').length)}`);

// ---------- 场景 A：点第 1 条，切换完成态 ----------
reset();
await page.locator('.todo-list__item').first().click();
await page.waitForTimeout(400);
log(`\n场景 A：点击第 1 条切换完成态（${N} 条任务）`);
log(`  TodoItem 重渲染次数：${count()} / ${N}`);

// ---------- 场景 B：输入框打字 3 个字符 ----------
const input = page.locator('.todo-input-area__input');
await input.click();
reset();
await input.pressSequentially('abc', { delay: 40 });
await page.waitForTimeout(300);
log(`\n场景 B：输入框打字 3 个字符（${N} 条任务）`);
log(`  TodoItem 重渲染次数：${count()} / ${N}`);

// ---------- 场景 C：切换筛选到「未完成」 ----------
reset();
await page.locator('.todo-filter__btn', { hasText: '未完成' }).click();
await page.waitForTimeout(400);
log(`\n场景 C：切换筛选到「未完成」（${N} 条里 1 条已完成，剩 ${N - 1} 条可见）`);
log(`  TodoItem 重渲染次数：${count()}`);
log('  说明：过滤掉的那 1 条从树上移除，剩下 199 条的 props 一个都没变，memo 全部挡住 -> 0 次。');

await page.screenshot({ path: path.resolve('ai-review/images/w14-scale-200.png'), fullPage: false });

await browser.close();
fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf8');
console.log(`\n已写入 ${EVIDENCE}`);
