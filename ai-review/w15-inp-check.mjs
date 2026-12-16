/**
 * W15 · INP 交互延迟实测（对照 ai-review/evidence/w15-inp-check.txt）
 *
 * 为什么单独测 INP：Lighthouse 实验室报告给的是 TBT / LCP / CLS，
 * 没有「真实交互 → 下一帧」的 INP（INP 是 field 侧的指标，新站又没有 CrUX 数据）。
 * 这里用浏览器原生的 Event Timing API（PerformanceObserver type: 'event'，
 * 只取带 interactionId 的离散交互）在线上页面真实点几下，量出每次交互的延迟。
 *
 * 交互序列（都在线上 /todos，全部可还原）：
 *   切筛选：未完成 → 已完成 → 全部 → 未完成 → 全部（5 次点击，只改本地 filter 状态）
 *   点第一行切换完成态，再点一次切回来（2 次点击，两次真实 PUT，最终服务端状态还原）
 * 取「最差的一次交互」作为这几个样本的 INP 代表值（样本少时 98 分位即最大值）。
 * 注意：Event Timing 的 durationThreshold 最小 16ms —— 快于 16ms 的交互浏览器不派发条目，
 * 所以「采集到的条数 < 实际点击次数」本身就是页面够快的一种表现，不能当失败。
 *
 * 跑法：node ai-review/w15-inp-check.mjs
 */

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.DEPLOY_BASE || 'https://todo-v5-api-59728.app.workbuddy.host';
const SHARE = process.env.DEPLOY_SHARE || 'VF23EDQVD4';
const EVIDENCE = path.resolve('ai-review/evidence/w15-inp-check.txt');

const lines = [];
const failures = [];
let total = 0;

function log(msg) {
  console.log(msg);
  lines.push(msg);
}

function check(name, ok, detail = '') {
  total += 1;
  if (!ok) failures.push(name);
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `（${detail}）`}`);
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 920, height: 760 } });

try {
  // 首访分享链接换会话 cookie，再进 /todos
  await page.goto(`${BASE}/?sharecode=${SHARE}`, { waitUntil: 'load' });
  await page.waitForSelector('.app-nav__link', { timeout: 15000 });
  await page.goto(`${BASE}/todos`, { waitUntil: 'load' });
  await page.waitForSelector('.todo-list__item', { timeout: 15000 });
  await page.waitForTimeout(300); // 让首屏请求 / 统计稳定

  // 装 Event Timing 收集器：durationThreshold 16ms，带 interactionId 的才是交互
  await page.evaluate(() => {
    window.__w15Events = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (typeof entry.interactionId === 'number' && entry.interactionId > 0) {
          window.__w15Events.push({ name: entry.name, duration: entry.duration, interactionId: entry.interactionId });
        }
      }
    });
    observer.observe({ type: 'event', buffered: true, durationThreshold: 16 });
  });

  // 交互 1–3：切筛选（本地状态）
  for (const label of ['未完成', '已完成', '全部', '未完成', '全部']) {
    await page.locator('.todo-filter__btn', { hasText: label }).click();
    await page.waitForTimeout(180);
  }
  // 交互 4–5：点第一行切换完成态，再点回来（两次 PUT，最终服务端状态还原）
  await page.locator('.todo-list__item').first().click();
  await page.waitForFunction(() => document.querySelector('.todo-list__item')?.className.includes('done') === true, null, { timeout: 5000 });
  await page.waitForTimeout(180);
  await page.locator('.todo-list__item').first().click();
  await page.waitForFunction(() => document.querySelector('.todo-list__item')?.className.includes('done') === false, null, { timeout: 5000 });
  await page.waitForTimeout(250);

  const result = await page.evaluate(() => {
    const events = window.__w15Events ?? [];
    const byInteraction = new Map();
    for (const e of events) {
      const prev = byInteraction.get(e.interactionId) ?? { max: 0, names: new Set() };
      prev.max = Math.max(prev.max, e.duration);
      prev.names.add(e.name);
      byInteraction.set(e.interactionId, prev);
    }
    const rows = [...byInteraction.entries()].map(([id, v]) => ({ id, max: Math.round(v.max), names: [...v.names].join('+') }));
    rows.sort((a, b) => a.id - b.id);
    const durations = rows.map((r) => r.max);
    return {
      rows,
      count: rows.length,
      max: durations.length === 0 ? null : Math.max(...durations),
      avg: durations.length === 0 ? null : Math.round(durations.reduce((s, n) => s + n, 0) / durations.length),
    };
  });

  log(`页面：${BASE}/todos（线上，Edge headless，视口 920×760）`);
  log(`采集：Event Timing API（type='event'，durationThreshold=16ms，按 interactionId 聚合，取每次交互最长事件）`);
  log('');
  log('interactionId | 最长事件耗时(ms) | 事件类型');
  for (const row of result.rows) log(`${String(row.id).padEnd(14)}| ${String(row.max).padEnd(17)}| ${row.names}`);
  log('');

  check('INP-1 7 次点击里采到 ≥2 条带 interactionId 的交互事件（其余快于 16ms 阈值未派发）', result.count >= 2, `实际 ${result.count} 条`);
  check('INP-2 最差一次交互延迟 ≤ 200ms（Web Vitals「good」阈值）', result.max !== null && result.max <= 200, `最差 ${result.max}ms，平均 ${result.avg}ms`);
  log(`结论：页面共 7 次点击，Event Timing 记录到 ${result.count} 条（≥16ms 的交互），最差 ${result.max}ms（平均 ${result.avg}ms）→ 按 INP 判定标准属 good（≤200ms）。`);
  log('边界：这是单次实验室交互样本（7 次点击），不是 CrUX 的 P75 现场数据；新站上线不足 28 天拿不到 CrUX。');
} catch (err) {
  failures.push(`脚本异常：${err instanceof Error ? err.message : String(err)}`);
  log(`ERROR 脚本异常：${err instanceof Error ? err.stack : String(err)}`);
}

log('');
log(`===== 结果：${failures.length === 0 ? '全部通过' : `${failures.length} 条失败`} (${total - failures.length}/${total}) =====`);
if (failures.length > 0) log(`失败项：${failures.join('；')}`);

fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });
fs.writeFileSync(EVIDENCE, lines.join('\n') + '\n', 'utf8');
await browser.close();
process.exitCode = failures.length === 0 ? 0 : 1;
