/**
 * W14 反证实验：把 localStorage 塞进 useTodos 会怎样？
 *
 * 这是「最省事」的写法 —— 既然 Hook 管着 todos，顺手在里面写盘，页面就什么都不用管。
 * 但两个页面调用同一个 Hook、又写同一个 key 时，它们会互相覆盖：
 * ArchivePage 是纯内存演示页，它一渲染就会把 TodoPage 的数据冲掉。
 *
 * 用法：node ai-review/w14-persist-bad.mjs   （需 npm run build + preview）
 */

import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const BASE = 'http://localhost:4173';
const EVIDENCE = path.resolve('ai-review/evidence/w14-persist-bad.txt');

const lines = [];
const log = (m) => {
  console.log(m);
  lines.push(m);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 920, height: 640 }, deviceScaleFactor: 2 });

const texts = () => page.evaluate(() => [...document.querySelectorAll('.todo-list__text')].map((n) => n.textContent));
const stored = () => page.evaluate(() => localStorage.getItem('todos'));

async function addTodo(text) {
  await page.locator('.todo-input-area__input').fill(text);
  await page.locator('.todo-input-area__btn').click();
  await page.waitForTimeout(200);
}

await page.goto(`${BASE}/todos`);
await page.evaluate(() => localStorage.removeItem('todos'));
await page.reload();
await page.waitForSelector('.todo-input-area__input');

await addTodo('任务A-写周报');
log(`步骤 1　/todos 加「任务A」`);
log(`  页面列表 = ${JSON.stringify(await texts())}`);
log(`  localStorage = ${await stored()}`);

await page.locator('.app-nav__link', { hasText: '归档区' }).click();
await page.waitForSelector('.archive-hint');
log(`\n步骤 2　切到 /archive（演示页，什么都没加）`);
log(`  页面列表 = ${JSON.stringify(await texts())}`);
log(`  localStorage = ${await stored()}`);

await addTodo('任务B-归档一条');
log(`\n步骤 3　在 /archive 加「任务B」`);
log(`  页面列表 = ${JSON.stringify(await texts())}`);
log(`  localStorage = ${await stored()}`);

await page.locator('.app-nav__link', { hasText: 'Todo 列表' }).click();
await page.waitForSelector('.todo-list__text, .todo-list__empty');
log(`\n步骤 4　回到 /todos（这是关键：TodoPage 重新挂载，会从 localStorage 惰性初始化）`);
log(`  页面列表 = ${JSON.stringify(await texts())}`);
log(`  localStorage = ${await stored()}`);
await page.screenshot({ path: path.resolve('ai-review/images/w14-persist-bad.png'), fullPage: false });

const after = await texts();
const broken = after.includes('任务B-归档一条') && !after.includes('任务A-写周报');
log(`\n结论：${broken ? '任务A 被任务B 覆盖了 —— 演示页把正式页的数据冲掉了' : '未复现（本次数据未冲突）'}`);

await browser.close();
fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf8');
console.log(`\n已写入 ${EVIDENCE}`);
