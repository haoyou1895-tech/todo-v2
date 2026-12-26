/**
 * W15 实验 · /todos 路由对应的页面组件
 *
 * 数据源从 W12–W14 的 localStorage 换成了 Mock API：
 * - 列表来自 useTodos（GET /api/todos + PUT / DELETE / POST）；
 * - 统计来自 useStats（GET /api/stats）—— 两个独立数据区域，各管各的三态。
 *
 * 页面自己的职责只剩三件：保存 filter 这个纯 UI 状态、持有输入框 ref、
 * 把两个 Hook 的结果分发给 StatsPanel 与 TaskArea。分支都留在各自组件里（圈复杂度 ≤ 10）。
 *
 * 删掉的东西：W12 的 localStorage 持久化 Effect。
 * 数据源在后端之后，本地缓存不再是「唯一真相」，留着只会出现「刷新看到旧缓存、后端其实已经变了」。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Filter, Todo } from '../todo';
import StatsPanel from '../components/StatsPanel';
import TaskArea from '../components/TaskArea';
import { useTheme } from '../components/ThemeContext';
import ThemeToggle from '../components/ThemeToggle';
import { useStats } from '../hooks/useStats';
import { useTodos } from '../hooks/useTodos';

export default function TodoPage() {
  /**
   * W12：TodoPage 是 Context 的第二个消费者。
   * 它要从主题里拿到的不是「颜色」（颜色交给 CSS 变量），而是「文案要写深色还是浅色」。
   */
  const { theme } = useTheme();

  const {
    todos,
    loading,
    error,
    actionError,
    submitting,
    pendingIds,
    revision,
    retry,
    clearActionError,
    addTodo,
    toggleTodo,
    removeTodo,
    updateTodo,
  } = useTodos();

  const {
    stats,
    loading: statsLoading,
    error: statsError,
    retry: retryStats,
  } = useStats(revision);

  const [filter, setFilter] = useState<Filter>('all');
  // 添加成功后把光标送回输入框。这件事用 ref 做，不用 document.getElementById。
  const inputRef = useRef<HTMLInputElement | null>(null);

  /**
   * 「改」要读这条任务现在写的是什么，才能作为 prompt 的默认值。
   * 和 W14 同一个理由用 ref 镜像：若 useCallback 依赖 todos，每加一条任务 handleEdit 就是新函数，
   * 传给 TodoItem 的 onEdit 跟着变，memo 判不等，整个列表白渲染。
   */
  const todosRef = useRef<readonly Todo[]>(todos);
  useEffect(() => {
    todosRef.current = todos;
  }, [todos]);

  const handleAdd = useCallback(
    async (text: string): Promise<boolean> => {
      const ok = await addTodo(text);
      if (ok) inputRef.current?.focus();
      return ok;
    },
    [addTodo],
  );

  const handleEdit = useCallback(
    (id: number) => {
      const current = todosRef.current.find((t) => t.id === id);
      if (current === undefined) return;

      const input = window.prompt('修改任务内容', current.text);
      if (input === null) return; // 点了取消

      // 成败判定交给 API 层与业务层（空 / 超长 / 没改动都是 false），页面不自己判
      void updateTodo(id, input);
    },
    [updateTodo],
  );

  /** 与 W14 相同：包装函数存在的唯一原因是让 memo 判得出相等（引用稳定） */
  const handleToggle = useCallback(
    (id: number) => {
      void toggleTodo(id);
    },
    [toggleTodo],
  );

  const handleRemove = useCallback(
    (id: number) => {
      void removeTodo(id);
    },
    [removeTodo],
  );

  return (
    <div className="todo-app">
      <header className="todo-app__header">
        <h1 className="todo-app__title">Todo 列表 · V5.0</h1>
        <ThemeToggle />
      </header>

      {/*
        这行不参与配色，只用来「把 Context 的值显性化」：
        截图时能一眼看出 theme 真的被读到了，而不是碰巧 CSS 变量生效。
      */}
      <p className="todo-app__theme-hint">
        当前主题：{theme === 'dark' ? '深色 dark' : '浅色 light'}（由 Context 提供，未经过任何 props）
      </p>

      {/* 统计区：独立数据区域，自己的三态；stats 挂了不影响下面的任务列表 */}
      <StatsPanel stats={stats} loading={statsLoading} error={statsError} onRetry={retryStats} />

      {/* 任务区：另一个独立数据区域 */}
      <TaskArea
        todos={todos}
        loading={loading}
        error={error}
        actionError={actionError}
        submitting={submitting}
        pendingIds={pendingIds}
        filter={filter}
        inputRef={inputRef}
        onFilterChange={setFilter}
        onRetry={retry}
        onDismissActionError={clearActionError}
        onAdd={handleAdd}
        onToggle={handleToggle}
        onRemove={handleRemove}
        onEdit={handleEdit}
      />
    </div>
  );
}
