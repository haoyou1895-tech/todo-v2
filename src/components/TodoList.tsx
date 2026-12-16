/**
 * W11 实验 · TodoList（只负责「渲染成什么样」，不碰数据）
 *
 * 这里刻意保留两条分支：空列表提示 + 正常列表。
 * 空状态文案依赖 filter，所以要同时接 todos 和 filter 两个 props；
 * totalCount 是为了区分「一条都没有」和「筛出来一条都没有」—— 这两种空白对用户的意义完全不同。
 *
 * W15：新增可选的 pendingIds —— 哪些任务正在请求中，就禁用哪一行；
 * 不传时默认空集合，ArchivePage 演示页那边一行都不用改。
 */

import type { Filter, Todo } from '../todo';
import TodoItem from './TodoItem';

/** 模块级常量：避免默认参数每次渲染都 new 一个 Set（引用一变，传给 memo 子组件就白搭） */
const EMPTY_PENDING: ReadonlySet<number> = new Set<number>();

interface TodoListProps {
  readonly todos: readonly Todo[];
  readonly filter: Filter;
  readonly totalCount: number;
  readonly onToggle: (id: number) => void;
  readonly onRemove: (id: number) => void;
  /** W14：可选 —— 不给就不渲染「改」按钮，见 TodoItem 里的注释 */
  readonly onEdit?: (id: number) => void;
  /** W15：正在请求中的任务 id（切换 / 删除 / 修改在途时禁用该行） */
  readonly pendingIds?: ReadonlySet<number>;
}

function emptyText(filter: Filter, totalCount: number): string {
  if (totalCount === 0) return '暂无待办，添加一条吧';
  if (filter === 'done') return '还没有已完成的任务';
  return '当前筛选下没有任务';
}

export default function TodoList({
  todos,
  filter,
  totalCount,
  onToggle,
  onRemove,
  onEdit,
  pendingIds = EMPTY_PENDING,
}: TodoListProps) {
  if (todos.length === 0) {
    return (
      <ul className="todo-list">
        <li className="todo-list__empty">{emptyText(filter, totalCount)}</li>
      </ul>
    );
  }

  return (
    <ul className="todo-list">
      {todos.map((todo) => (
        // key 用业务 id，不用数组下标：下标会随删除变化，React 会错认成「同一项内容变了」，
        // 表现就是删掉中间一条后，下面几条的选中态 / 输入态错位。
        <TodoItem
          key={todo.id}
          todo={todo}
          onToggle={onToggle}
          onRemove={onRemove}
          onEdit={onEdit}
          disabled={pendingIds.has(todo.id)}
        />
      ))}
    </ul>
  );
}
