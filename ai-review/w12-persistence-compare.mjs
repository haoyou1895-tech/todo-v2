/**
 * W12 任务 3 · 对照实验：两个 Effect（靶子） vs 惰性初始化 + 单 Effect（修复版）
 *
 * 为什么要在 Node 里模拟，而不是打开浏览器手动点：
 * 靶子的问题是一个「中间态」—— 存储被写成 [] 之后、setState 生效之前，那个窗口只有一帧。
 * 在浏览器里肉眼看，页面从「有数据」变成「有数据」，什么都没发生；
 * 但在这个窗口里刷新 / 崩溃 / 关页面，数据就是永久丢失。
 * 抓不到的东西没法写进报告，所以把 React 的 effect 时序显式写出来跑一遍。
 *
 * 模拟依据（React 18/19 的确定行为，不是猜测）：
 * 1. 同一轮渲染里的 effect 按声明顺序执行：先「读」的那一个，后「写」的那一个；
 * 2. effect 里的 setState 不会改变当前这一轮渲染用的 todos，只会排下一轮渲染；
 * 3. 所以「写」effect 第一次执行时，读到的 todos 一定是初始值 —— 靶子里就是 []。
 */

const KEY = 'todos';

/** 带写入历史的假 localStorage：真实存储看不到「被覆盖过」，这里能 */
function makeStorage(initialRaw) {
  const map = new Map();
  if (initialRaw !== null && initialRaw !== undefined) map.set(KEY, initialRaw);
  const writes = [];
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      writes.push(String(v));
      map.set(k, String(v));
    },
    writes,
    current: () => map.get(KEY) ?? null,
  };
}

/** 与 src/todo.ts 的 parseStoredTodos 等价（5 条单测已覆盖，这里内联是避免 Node 直接跑 .ts） */
function safeParse(raw) {
  if (raw === null) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (t) =>
      t !== null &&
      typeof t === 'object' &&
      Number.isSafeInteger(t.id) &&
      t.id > 0 &&
      typeof t.text === 'string' &&
      t.text.trim() !== '' &&
      typeof t.completed === 'boolean',
  );
}

/** 靶子：两个 Effect，读用 JSON.parse（无保护），写在首帧就落盘 */
function runTwoEffects(initialRaw) {
  const ls = makeStorage(initialRaw);
  const trace = [];
  let todos = []; // useState<Todo[]>([]) —— 初始永远是空数组
  let crashed = null;

  trace.push(`render#0  todos=${JSON.stringify(todos)}`);
  try {
    // effect ①（读）：setState 只排下一轮渲染，不改这一轮的 todos
    const saved = ls.getItem(KEY);
    let next = null;
    if (saved) {
      next = JSON.parse(saved); // ← 没有 try-catch：坏 JSON 在这里直接抛
    }
    // effect ②（写）：用的仍是这一轮的 todos
    ls.setItem(KEY, JSON.stringify(todos));
    trace.push(`effect 写：localStorage <- ${JSON.stringify(todos)}`);

    if (next !== null) {
      todos = next;
      trace.push(`render#1  todos=${JSON.stringify(todos)}`);
      ls.setItem(KEY, JSON.stringify(todos));
      trace.push(`effect 写：localStorage <- 原数据（晚了一步）`);
    }
  } catch (err) {
    crashed = err;
    trace.push(`抛错：${err.name} ${err.message}`);
  }

  return { trace, writes: ls.writes, final: ls.current(), crashed, todos };
}

/** 修复版：惰性初始化读 + 单 Effect 写 */
function runLazySingleEffect(initialRaw) {
  const ls = makeStorage(initialRaw);
  const trace = [];
  // useState(() => parseStoredTodos(...))：首帧的 todos 就是正确的
  let todos = safeParse(ls.getItem(KEY));
  trace.push(`render#0  todos=${JSON.stringify(todos)}  （惰性初始化，首帧即正确）`);

  ls.setItem(KEY, JSON.stringify(todos)); // 唯一的写入点
  trace.push(`effect 写：localStorage <- ${JSON.stringify(todos)}`);

  return { trace, writes: ls.writes, final: ls.current(), crashed: null, todos };
}

const VALID = JSON.stringify([{ id: 1, text: '测试任务', completed: false }]);
const BROKEN_JSON = '{坏数据';
const NOT_ARRAY = '{"a":1}';

const cases = [
  { name: '场景一：存储里是一条合法任务', raw: VALID },
  { name: '场景二：存储里是损坏的 JSON', raw: BROKEN_JSON },
  { name: '场景三：存储里是合法 JSON 但不是数组', raw: NOT_ARRAY },
];

const out = [];
const say = (s) => {
  console.log(s);
  out.push(s);
};

for (const c of cases) {
  say('');
  say(`===== ${c.name}（localStorage.todos = ${c.raw}）=====`);

  const broken = runTwoEffects(c.raw);
  say('-- 靶子（两个 Effect）');
  broken.trace.forEach((t) => say(`   ${t}`));
  say(`   写入历史：${JSON.stringify(broken.writes)}`);
  say(`   最终存储：${broken.final}`);
  if (broken.crashed) say(`   结果：组件抛错 → 页面白屏（${broken.crashed.name}）`);

  const fixed = runLazySingleEffect(c.raw);
  say('-- 修复版（惰性初始化 + 单 Effect）');
  fixed.trace.forEach((t) => say(`   ${t}`));
  say(`   写入历史：${JSON.stringify(fixed.writes)}`);
  say(`   最终存储：${fixed.final}`);
}

// ---------- 结论断言 ----------
say('');
say('===== 断言 =====');
const results = [];
const assert = (name, ok, detail) => {
  results.push(ok);
  say(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  → ${detail}` : ''}`);
};

const b1 = runTwoEffects(VALID);
const f1 = runLazySingleEffect(VALID);

assert(
  '靶子：首帧会把空数组写进存储（中间态覆盖）',
  b1.writes[0] === '[]',
  `第一次写入=${b1.writes[0]}`,
);
assert(
  '修复版：首次写入就是原数据，不存在空数组中间态',
  f1.writes[0] === VALID && f1.writes.length === 1,
  `写入历史=${JSON.stringify(f1.writes)}`,
);
assert(
  '靶子：遇到损坏 JSON 直接抛错（SyntaxError）',
  runTwoEffects(BROKEN_JSON).crashed?.name === 'SyntaxError',
  'JSON.parse 无 try-catch',
);
assert(
  '修复版：损坏 JSON 回退空数组，不抛错',
  runLazySingleEffect(BROKEN_JSON).crashed === null &&
    runLazySingleEffect(BROKEN_JSON).final === '[]',
  '最终存储被清成 []（脏数据主动清掉，符合预期）',
);
assert(
  '靶子：非数组 JSON 会被原样塞进 state',
  !Array.isArray(runTwoEffects(NOT_ARRAY).todos),
  `todos=${JSON.stringify(runTwoEffects(NOT_ARRAY).todos)} → 渲染 todos.map 时崩`,
);
assert(
  '修复版：非数组 JSON 被挡在 state 之外',
  Array.isArray(runLazySingleEffect(NOT_ARRAY).todos) &&
    runLazySingleEffect(NOT_ARRAY).todos.length === 0,
  'todos=[]',
);

say('');
say(`结果：${results.every(Boolean) ? '6 项断言全部通过' : '存在失败项'}`);

import fs from 'node:fs';
import path from 'node:path';
fs.mkdirSync(path.resolve('ai-review/evidence'), { recursive: true });
fs.writeFileSync(path.resolve('ai-review/evidence/w12-persistence-compare.txt'), out.join('\n'), 'utf8');
