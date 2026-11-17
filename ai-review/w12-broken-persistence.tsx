/**
 * W12 任务 3 · 靶子代码（课件给的「有问题的持久化逻辑」，原样保存，未做任何修改）
 *
 * 两个 Effect 看起来分工清楚：一个负责读，一个负责写。
 * 问题恰恰出在「分工」上 —— 读的那次 setState 是异步的，
 * 而写的那次在首帧就按「当前 render 的 todos」落盘了。
 */

import { useEffect, useState } from 'react';
import type { Todo } from '../src/todo';

export default function BrokenTodoApp() {
  const [todos, setTodos] = useState<Todo[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('todos');
    if (saved) setTodos(JSON.parse(saved));
  }, []);

  useEffect(() => {
    localStorage.setItem('todos', JSON.stringify(todos));
  }, [todos]);

  return null;
}
