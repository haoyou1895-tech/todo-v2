/**
 * W12 任务 3 · AI 对上面靶子的修复结果（存证用，核心逻辑与 src/components/TodoApp.tsx 一致）
 *
 * 三处实质改动：
 * 1. 读从 Effect 挪进 useState 的惰性初始化 —— 首帧就有正确数据，不存在「先空后满」的窗口；
 * 2. 只留一个 Effect 负责写，依赖 [todos]；
 * 3. 解析入口加 try-catch + Array.isArray + 逐条字段校验（复用 W9 的 parseStoredTodos）。
 */

import { useEffect, useState } from 'react';
import { parseStoredTodos, type Todo } from '../src/todo';

const STORAGE_KEY = 'todos';

export default function FixedTodoApp() {
  // 读：惰性初始化，只在首次挂载时执行一次
  const [todos, setTodos] = useState<Todo[]>(() => parseStoredTodos(localStorage.getItem(STORAGE_KEY)));

  // 写：唯一的写入点
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
  }, [todos]);

  return null;
}
