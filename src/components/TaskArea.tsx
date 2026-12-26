/**
 * W15 · TaskArea（任务区：三态分支 + 表单 + 筛选 + 列表）
 *
 * 只做展示与分支，不持有任何请求状态 —— 数据与回调全部由 TodoPage 从 useTodos 拿下来传入。
 * 三态在这里显式写成三条分支：
 *   loading  → 「任务加载中…」
 *   error    → 错误文案 + 重试按钮（不渲染列表，也不留空白）
 *   正常     → 操作失败提示条（有才显示）+ 输入表单 + 筛选 + 列表
 */

import { useMemo, type RefObject } from 'react';
import type { Filter, Todo } from '../todo';
import FilterBar from './FilterBar';
import TodoForm from './TodoForm';
import TodoList from './TodoList';

interface TaskAreaProps {
  readonly todos: readonly Todo[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly actionError: string | null;
  readonly submitting: boolean;
  readonly pendingIds: ReadonlySet<number>;
  readonly filter: Filter;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onFilterChange: (filter: Filter) => void;
  readonly onRetry: () => void;
  readonly onDismissActionError: () => void;
  readonly onAdd: (text: string) => boolean | Promise<boolean>;
  readonly onToggle: (id: number) => void;
  readonly onRemove: (id: number) => void;
  readonly onEdit: (id: number) => void;
}

/**
 * 按筛选条件派生可见列表。
 * 刻意不把「可见列表」也放进 State —— 它是 todos + filter 的派生值，
 * 存一份就等于给自己留一条「两份数据不同步」的后路。
 */
function filterTodos(todos: readonly Todo[], filter: Filter): Todo[] {
  if (filter === 'all') return [...todos];
  if (filter === 'done') return todos.filter((t) => t.completed);
  return todos.filter((t) => !t.completed);
}

export default function TaskArea(props: TaskAreaProps) {
  const { todos, loading, error, actionError, filter } = props;

  /** 派生值：只有 todos 或 filter 变了才重算 */
  const visible = useMemo(() => filterTodos(todos, filter), [todos, filter]);

  if (loading) {
    return (
      <p className="todo-state todo-state--loading" role="status">
        任务加载中…
      </p>
    );
  }

  if (error !== null) {
    return (
      <div className="todo-state todo-state--error" role="alert">
        <p className="todo-state__msg">任务加载失败：{error}</p>
        <button className="state-btn" type="button" onClick={props.onRetry}>
          重试
        </button>
      </div>
    );
  }

  return (
    <>
      {actionError !== null && (
        <p className="todo-action-error" role="alert">
          <span>{actionError}</span>
          <button className="state-btn state-btn--inline" type="button" onClick={props.onDismissActionError}>
            知道了
          </button>
        </p>
      )}

      <TodoForm onAdd={props.onAdd} inputRef={props.inputRef} submitting={props.submitting} />

      <FilterBar value={filter} onChange={props.onFilterChange} />

      <TodoList
        todos={visible}
        filter={filter}
        totalCount={todos.length}
        onToggle={props.onToggle}
        onRemove={props.onRemove}
        onEdit={props.onEdit}
        pendingIds={props.pendingIds}
      />
    </>
  );
}
