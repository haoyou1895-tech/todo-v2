/**
 * W14 实验 · useLocalTodos（本地内存版 useTodos，W15 起留给 ArchivePage 演示页用）
 *
 * 一句话说清它是什么：把「一份 Todo 状态 + 三个操作」打包成一个函数，
 * 让两个页面都能调用，但**每一处调用都是一份独立的状态**（这一点是任务 3 的全部争论点）。
 *
 * 三条边界，都是我自己画的：
 *
 * 1. 这个 Hook 不负责持久化。
 *    localStorage 是「页面级」的决定：TodoPage 要写盘，ArchivePage 只要纯内存。
 *    一旦把 setItem 塞进 Hook，演示页就会把它的任务写进 TodoPage 的 key，
 *    两页的「状态独立」当场变成假独立 —— 状态独立，存储却没独立，等于没独立。
 *
 * 2. 不把 setTodos 暴露出去。
 *    页面拿到 setTodos 就会绕开 addTodo / toggleTodo 直接改数组，
 *    那三个函数就不再是唯一入口，「业务规则只在 todo.ts 里」这条从 W9 开始的约束就废了。
 *    代价是 useCallback 必须写在 Hook 内部（页面手里没有 setter，没法自己在外面包）。
 *
 * 3. 返回的回调引用必须永远稳定，否则 React.memo 白写。
 *    这就是下面那个 useRef 镜像的全部理由，见 addTodo 上的注释。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addTodo as addTodoRule,
  nextTodoId,
  removeTodo as removeTodoRule,
  toggleTodo as toggleTodoRule,
  updateTodo as updateTodoRule,
  type Todo,
} from '../todo';

export interface UseLocalTodosResult {
  readonly todos: Todo[];
  /** 返回 true 表示这条已经入库（表单据此决定要不要清空输入框） */
  readonly addTodo: (text: string) => boolean;
  readonly toggleTodo: (id: number) => void;
  readonly removeTodo: (id: number) => void;
  /** 返回 true 表示文本真的改了（空 / 超长 / 没改都算 false） */
  readonly updateTodo: (id: number, text: string) => boolean;
}

export function useLocalTodos(initial: Todo[] | (() => Todo[])): UseLocalTodosResult {
  // 惰性初始化：传函数进来时只在首次挂载执行一次，
  // TodoPage 把「读 localStorage」放在这个函数里，解析 JSON 就不会每次渲染都白跑一遍。
  const [todos, setTodos] = useState<Todo[]>(initial);

  /**
   * 为什么需要这个 ref —— 这是本周唯一一个「必须想清楚」的取舍：
   *
   * addTodo 要告诉表单「这条到底加进去了没有」（返回 boolean），
   * 而函数式更新 setTodos(prev => ...) 的 updater 是纯函数，拿不到返回值。
   * 所以最直白的写法是 useCallback((text) => {...}, [todos]) —— 依赖 todos，能读到最新值。
   * 但那样一来 todos 一变，addTodo 就是新函数，传给 TaskItem 的 onToggle / onRemove 同理，
   * React.memo 每次比较都判不等，memo 等于没写。
   *
   * 结论：用 ref 存一份最新值的镜像，addTodo 依赖空数组、引用永远稳定，
   * 需要「当前值」时读 ref.current。代价是 ref 的更新时机要自己管（见下面两处）。
   */
  const latest = useRef<Todo[]>(todos);

  // 时机一：每次提交渲染之后同步。
  // 覆盖 toggle / remove 这类走函数式更新的路径 —— 它们不需要返回值，交给 Effect 就够了。
  useEffect(() => {
    latest.current = todos;
  }, [todos]);

  const addTodo = useCallback((text: string): boolean => {
    const prev = latest.current;
    const next = addTodoRule(prev, text, nextTodoId(prev));
    // 长度没变 = 业务层判定这条无效（空 / 超长），不写盘、不清空输入框
    if (next.length === prev.length) return false;

    // 时机二：这里必须手动同步。
    // 因为 Effect 要到渲染之后才跑，而「同一事件里连续调两次 addTodo」时渲染还没发生，
    // 不手动写这一行，第二次读到的还是旧值，后一条会把前一条覆盖掉。
    latest.current = next;
    setTodos(next);
    return true;
  }, []);

  // 下面两个只依赖 prev，函数式更新即可，天然不需要读最新 todos。
  const toggleTodo = useCallback((id: number) => {
    setTodos((prev) => toggleTodoRule(prev, id));
  }, []);

  const removeTodo = useCallback((id: number) => {
    setTodos((prev) => removeTodoRule(prev, id));
  }, []);

  /**
   * 第四个函数，模板只点名了三个 —— 我的理由是 W11 那条教训：
   * 「改一条」不能用「删掉再加一条」，它会换 id、也会把这条跳到列表末尾。
   * 所以页面必须能直接调用 updateTodo，否则只剩两条路：暴露 setTodos（规则 2 破了），
   * 或者让页面自己拿 todos 组一个新数组传回去（页面绕开业务层直接造数据，更糟）。
   * 三害相权，多给一个入口最轻。
   */
  const updateTodo = useCallback((id: number, text: string): boolean => {
    const prev = latest.current;
    const next = updateTodoRule(prev, id, text);
    const before = prev.find((t) => t.id === id);
    const after = next.find((t) => t.id === id);

    // 文本没变 = 输入非法（空 / 超长 / 没改动），不写盘，保持原状
    if (before === undefined || after === undefined || after.text === before.text) return false;

    latest.current = next;
    setTodos(next);
    return true;
  }, []);

  return { todos, addTodo, toggleTodo, removeTodo, updateTodo };
}
