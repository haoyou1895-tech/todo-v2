/**
 * W15 · FilterBar（筛选按钮条）
 *
 * 把「选项 → 文案」做成模块级常量表，顺手把原来 JSX 里三层嵌套三元（value === 'all' ? ... : ...）
 * 移出去 —— 圈复杂度从这一块降下来，加一个筛选项也只改表。
 */

import type { Filter } from '../todo';

const FILTERS: readonly { readonly value: Filter; readonly label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '未完成' },
  { value: 'done', label: '已完成' },
];

interface FilterBarProps {
  readonly value: Filter;
  readonly onChange: (filter: Filter) => void;
}

export default function FilterBar({ value, onChange }: FilterBarProps) {
  return (
    <div className="todo-filter">
      {FILTERS.map((item) => (
        <button
          key={item.value}
          className={item.value === value ? 'todo-filter__btn is-active' : 'todo-filter__btn'}
          type="button"
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
