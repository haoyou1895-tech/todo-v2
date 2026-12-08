/**
 * W14 实验 · /todos 路由对应的页面组件
 *
 * 本周它被「削」了一次：原来住在这里的 add / toggle / remove 三件事搬进了 hooks/useTodos.ts，
 * 页面只剩三个职责 ——
 * 1. 决定初始值从哪来（localStorage）并负责写回（持久化是页面级决定，不进 Hook）；
 * 2. 保存 filter 这个纯 UI 状态；
 * 3. 把 Hook 返回的东西接到组件上。
 *
 * 三条从 W9 起就没变过的约束照旧：业务规则只在 todo.ts；不可变更新由纯函数保证；
 * 脏数据只从 parseStoredTodos 进来。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseStoredTodos, type Filter, type Todo } from '../todo';
import TodoForm from '../components/TodoForm';
import TodoList from '../components/TodoList';
import { useTheme } from '../components/ThemeContext';
import ThemeToggle from '../components/ThemeToggle';
import { useTodos } from '../hooks/useTodos';

const STORAGE_KEY = 'todos';

function isFilter(value: string): value is Filter {
  return value === 'all' || value === 'active' || value === 'done';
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

export default function TodoPage() {
  /**
   * W12：TodoPage 是 Context 的第二个消费者。
   * 它要从主题里拿到的不是「颜色」（颜色交给 CSS 变量），而是「文案要写深色还是浅色」。
   */
  const { theme } = useTheme();

  // 惰性初始化：只在首次挂载时读一次 localStorage。
  // 传函数进去，Hook 内部的 useState 会把它当 lazy initializer，而不是当成一个在渲染里算出来的值。
  const { todos, addTodo, toggleTodo, removeTodo, updateTodo } = useTodos(() =>
    parseStoredTodos(localStorage.getItem(STORAGE_KEY)),
  );

  const [filter, setFilter] = useState<Filter>('all');
  // 添加成功后把光标送回输入框。这件事用 ref 做，不用 document.getElementById。
  const inputRef = useRef<HTMLInputElement | null>(null);

  // 副作用只放在这里：State 变了才写盘。绝不在 render 里写 localStorage。
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
  }, [todos]);

  /**
   * 「改」这个动作要读「这条现在写的是什么」，才能作为 prompt 的默认值。
   * 最直接的写法是依赖 todos：useCallback((id) => {...}, [todos])。
   * 但那样每加一条任务，handleEdit 就是新函数 —— 传给 TodoItem 的 onEdit 也跟着变，
   * React.memo 判不等，列表里所有已存在的项全部重渲染。加一条任务重渲染 200 条，这就是代价。
   * 所以用一份 ref 镜像换空依赖：引用永远稳定，需要当前值时读 ref.current。
   * （这和 Hook 里那个 latest 是同一个手法，只是这次是在页面层。）
   */
  const todosRef = useRef<Todo[]>(todos);
  useEffect(() => {
    todosRef.current = todos;
  }, [todos]);

  const handleAdd = useCallback(
    (text: string): boolean => {
      const ok = addTodo(text);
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

      // 成败判定交给业务层（文本没变 = 输入非法），页面不自己判长度、不自己比文本
      updateTodo(id, input);
    },
    [updateTodo],
  );

  /**
   * W14 优化：这两个包装函数存在的唯一原因是「让 memo 判得出相等」。
   *
   * 直接把 Hook 的 toggleTodo 传下去其实已经够稳（Hook 里是空依赖 useCallback），
   * 但一旦在 JSX 里写成 onToggle={(id) => toggleTodo(id)}，每次渲染都会造一个新函数，
   * TodoItem 的 props 全部判不等 —— memo 直接失效（这就是上面 lifted 那一组 15 次的来源）。
   * 所以内联箭头必须搬到外面，用 useCallback 把引用钉住。
   * 依赖写 toggleTodo / removeTodo，不是空数组：它们万一变了，这里的包装也得跟着变。
   */
  const handleToggle = useCallback(
    (id: number) => {
      toggleTodo(id);
    },
    [toggleTodo],
  );

  const handleRemove = useCallback(
    (id: number) => {
      removeTodo(id);
    },
    [removeTodo],
  );

  /**
   * useMemo：缓存「筛选结果」，只有 todos 或 filter 变了才重算。
   *
   * 诚实地说，在这一版代码里它的收益接近 0 —— 因为 TodoItem 已经是 memo，
   * 判断重不重渲染看的是每个 todo 对象的引用，不是数组的引用；
   * 复不复用这个数组，对列表节点的开销没有影响。
   * 留着它的理由不是性能，是语义：派生值不该在每次渲染都重新建一个新数组。
   * 这条判断写在记录里了，免得下次有人以为「加了 useMemo 就更快了」。
   */
  const visible = useMemo(() => filterTodos(todos, filter), [todos, filter]);

  return (
    <div className="todo-app">
      <header className="todo-app__header">
        <h1 className="todo-app__title">Todo 列表 · V4.0</h1>
        <ThemeToggle />
      </header>

      {/*
        这行不参与配色，只用来「把 Context 的值显性化」：
        截图时能一眼看出 theme 真的被读到了，而不是碰巧 CSS 变量生效。
      */}
      <p className="todo-app__theme-hint">
        当前主题：{theme === 'dark' ? '深色 dark' : '浅色 light'}（由 Context 提供，未经过任何 props）
      </p>

      <TodoForm onAdd={handleAdd} inputRef={inputRef} />

      <div className="todo-filter">
        {(['all', 'active', 'done'] as const).map((value) => (
          <button
            key={value}
            className={value === filter ? 'todo-filter__btn is-active' : 'todo-filter__btn'}
            type="button"
            onClick={() => {
              if (isFilter(value)) setFilter(value);
            }}
          >
            {value === 'all' ? '全部' : value === 'active' ? '未完成' : '已完成'}
          </button>
        ))}
      </div>

      <TodoList
        todos={visible}
        filter={filter}
        totalCount={todos.length}
        onToggle={handleToggle}
        onRemove={handleRemove}
        onEdit={handleEdit}
      />
    </div>
  );
}
