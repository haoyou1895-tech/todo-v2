/**
 * W14 实验 · ArchivePage（路由 /archive，最小演示页）
 *
 * 它存在的唯一目的：证明「同一个 Hook 被两个页面调用」和「两个页面共享同一份状态」
 * 是两件完全不同的事。这里不读 localStorage、不写 localStorage，纯内存 ——
 * 刷新就没了，那正好说明它是独立的一份 State，不是 TodoPage 的副本。
 *
 * 刻意做小：没有筛选、没有持久化、没有归档流程，只有「加一条 / 点一下 / 删掉」。
 * 演示页一旦长出业务，它证明的东西就不纯粹了。
 *
 * W15：useTodos 接上 API 之后，这页改用 useLocalTodos（原 W14 的纯内存实现）。
 * 理由：这页要证明的是「纯内存状态独立」，不是「再发一遍请求」——
 * 如果它跟着走 API，它的数据会变成后端那份，就不再是独立演示页了。
 */

import { useRef } from 'react';
import { useTheme } from '../components/ThemeContext';
import TodoForm from '../components/TodoForm';
import TodoList from '../components/TodoList';
import { useLocalTodos } from '../hooks/useLocalTodos';

export default function ArchivePage() {
  const { theme } = useTheme();

  // 关键一行：本地内存版 Hook —— 它内部的 useState 新开一份 State，和 TodoPage 那份毫无关系
  const { todos, addTodo, toggleTodo, removeTodo } = useLocalTodos([]);

  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleAdd(text: string): boolean {
    const ok = addTodo(text);
    if (ok) inputRef.current?.focus();
    return ok;
  }

  return (
    <div className="todo-app">
      <header className="todo-app__header">
        <h1 className="todo-app__title">归档区（演示）· V5.0</h1>
      </header>

      <p className="todo-app__theme-hint">
        当前主题：{theme === 'dark' ? '深色 dark' : '浅色 light'}（由 Context 提供，未经过任何 props）
      </p>

      <p className="archive-hint">
        本页用的是本地内存版 Hook <code>useLocalTodos</code>，不访问接口：
        这里加的任务不会出现在 Todo 页，刷新即消失（纯内存，无持久化）。
      </p>

      <TodoForm onAdd={handleAdd} inputRef={inputRef} />

      {/* 不传 onEdit：演示页不给编辑能力，TodoList 会自动少渲染一个「改」按钮 */}
      <TodoList todos={todos} filter="all" totalCount={todos.length} onToggle={toggleTodo} onRemove={removeTodo} />
    </div>
  );
}
