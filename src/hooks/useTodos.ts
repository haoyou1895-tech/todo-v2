/**
 * W15 实验 · useTodos（V5.0：数据源从「本地假数据 / localStorage」换成 Mock API）
 *
 * 和 W14 那版的分工区别：
 * - W14 只管「一份内存数组 + 三个同步操作」，状态独立是重点；
 * - W15 要管「一次真实网络请求的完整生命周期」：三态、超时、取消、重试、防重复。
 *
 * 四条设计决定：
 * 1. 三态是 loading / error / data 三个独立 state，不是一个 status 字符串 ——
 *    「失败时保留旧数据」需要两者同时存在（loading=true 时 data 可以是上一批）。
 * 2. 拉取放在 useEffect 里，依赖只有 reloadCount：挂载时跑一次，点重试 +1 再跑。
 *    清理函数同时做三件事：置 disposed、清超时定时器、abort 在途请求。
 * 3. abort 不是错误：Chunk 1 里主动取消（卸载 / 重试触发的新 Effect）不写 error、不报错。
 *    只有「超时触发的 abort」才写超时文案，靠 timedOut 这个布尔值区分。
 * 4. 防重复提交分两条线：
 *    - 新增用 submitting（布尔）：同一时刻只允许一个 POST 在途；
 *    - 切换 / 删除 / 修改用 pendingIds（每条任务单独标记）：只拦同一条的重复操作，
 *      不会因为改 A 就把 B 也锁住。
 *    判断都同时看 ref（同步闸门）和 state（驱动 disabled 渲染）：
 *    state 要等下一次渲染才更新，同一帧里的第二次点击只能靠 ref 拦住。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createTodo,
  deleteTodo as deleteTodoApi,
  fetchTodos,
  toApiError,
  updateTodo as updateTodoApi,
} from '../api/todos';
import { MAX_TEXT_LENGTH, type Todo } from '../todo';

/** 单次拉取的超时上限：fetch 默认没有超时，挂住的请求会把 loading 永远卡在 true */
export const REQUEST_TIMEOUT_MS = 8000;

export interface UseTodosResult {
  readonly todos: readonly Todo[];
  /** 列表首次加载 / 重试中 */
  readonly loading: boolean;
  /** 列表加载失败的提示（null 表示没有失败）；失败时列表区显示错误 + 重试 */
  readonly error: string | null;
  /** 新增 / 切换 / 删除 / 修改失败的提示：只提示，不清空已加载的列表 */
  readonly actionError: string | null;
  /** 新增请求在途（驱动「添加」按钮 disabled） */
  readonly submitting: boolean;
  /** 正在被切换 / 删除 / 修改的任务 id 集合（驱动该行 disabled） */
  readonly pendingIds: ReadonlySet<number>;
  /**
   * 数据版本号：任何一次「服务端已确认的写操作」成功后 +1。
   * 统计区（useStats）把它放进 Effect 依赖 —— 写完一条，统计跟着重拉，
   * 但两个 Hook 的 state 仍然各管各的（只是共享一个「什么时候该重新问一下」的信号）。
   */
  readonly revision: number;
  readonly retry: () => void;
  readonly clearActionError: () => void;
  readonly addTodo: (text: string) => Promise<boolean>;
  readonly toggleTodo: (id: number) => Promise<void>;
  readonly removeTodo: (id: number) => Promise<void>;
  readonly updateTodo: (id: number, text: string) => Promise<boolean>;
}

/** 与业务层同一条输入规则：去空白后非空且不超过上限；不合格直接拦在本地，不发请求 */
function normalizeInput(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '' || trimmed.length > MAX_TEXT_LENGTH) return null;
  return trimmed;
}

export function useTodos(): UseTodosResult {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<number>>(() => new Set<number>());
  const [reloadCount, setReloadCount] = useState(0);
  const [revision, setRevision] = useState(0);

  // ref 镜像：三个回调都不想因为「读到最新值」而把引用换掉（memo 的前提，W14 的结论），
  // 所以最新值放 ref 里读，回调本身的依赖数组保持稳定。
  const todosRef = useRef<Todo[]>(todos);
  const submittingRef = useRef(false);
  const pendingRef = useRef<Set<number>>(new Set<number>());

  // —— 拉取：三态 + 超时 + 清理 + 依赖变化时的竞态防护 ——
  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    let disposed = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    async function load(): Promise<void> {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchTodos({ signal: controller.signal });
        if (disposed || controller.signal.aborted) return;
        todosRef.current = data;
        setTodos(data);
      } catch (err) {
        if (disposed) return;
        if (timedOut) {
          setError(`请求超时（超过 ${REQUEST_TIMEOUT_MS / 1000} 秒）`);
          return;
        }
        const apiError = toApiError(err);
        // 主动取消不是故障：界面保持原状，不写 error
        if (apiError.kind === 'abort') return;
        setError(apiError.message);
      } finally {
        clearTimeout(timeoutId);
        // 已失效的 Effect 不碰任何状态（loading 由新 Effect 负责）
        if (!disposed) setLoading(false);
      }
    }

    void load();

    return () => {
      disposed = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [reloadCount]);

  const retry = useCallback(() => {
    setReloadCount((count) => count + 1);
  }, []);

  const clearActionError = useCallback(() => {
    setActionError(null);
  }, []);

  const markPending = useCallback((id: number, pending: boolean) => {
    const next = new Set(pendingRef.current);
    if (pending) next.add(id);
    else next.delete(id);
    pendingRef.current = next;
    setPendingIds(next);
  }, []);

  const addTodo = useCallback(async (text: string): Promise<boolean> => {
    // 同步闸门：state 还没重渲染时，第二次点击靠这一行拦住
    if (submittingRef.current) return false;
    const normalized = normalizeInput(text);
    if (normalized === null) return false;

    submittingRef.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      const created = await createTodo(normalized);
      // id 以服务端返回为准，本地不自己编
      const next = [...todosRef.current, created];
      todosRef.current = next;
      setTodos(next);
      setRevision((r) => r + 1);
      return true;
    } catch (err) {
      const apiError = toApiError(err);
      if (apiError.kind !== 'abort') setActionError(`添加失败：${apiError.message}`);
      return false;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, []);

  const toggleTodo = useCallback(
    async (id: number): Promise<void> => {
      if (pendingRef.current.has(id)) return;
      const target = todosRef.current.find((t) => t.id === id);
      if (target === undefined) return;

      markPending(id, true);
      setActionError(null);
      try {
        const updated = await updateTodoApi(id, { completed: !target.completed });
        const next = todosRef.current.map((t) => (t.id === id ? updated : t));
        todosRef.current = next;
        setTodos(next);
        setRevision((r) => r + 1);
      } catch (err) {
        const apiError = toApiError(err);
        if (apiError.kind !== 'abort') setActionError(`切换状态失败：${apiError.message}`);
      } finally {
        markPending(id, false);
      }
    },
    [markPending],
  );

  const removeTodo = useCallback(
    async (id: number): Promise<void> => {
      if (pendingRef.current.has(id)) return;

      markPending(id, true);
      setActionError(null);
      try {
        // DELETE 成功是 204 无响应体，API 层不会去解析 JSON
        await deleteTodoApi(id);
        const next = todosRef.current.filter((t) => t.id !== id);
        todosRef.current = next;
        setTodos(next);
        setRevision((r) => r + 1);
      } catch (err) {
        const apiError = toApiError(err);
        if (apiError.kind !== 'abort') setActionError(`删除失败：${apiError.message}`);
      } finally {
        markPending(id, false);
      }
    },
    [markPending],
  );

  const updateTodo = useCallback(
    async (id: number, text: string): Promise<boolean> => {
      if (pendingRef.current.has(id)) return false;
      const normalized = normalizeInput(text);
      if (normalized === null) return false;

      markPending(id, true);
      setActionError(null);
      try {
        const updated = await updateTodoApi(id, { text: normalized });
        const next = todosRef.current.map((t) => (t.id === id ? updated : t));
        todosRef.current = next;
        setTodos(next);
        setRevision((r) => r + 1);
        return true;
      } catch (err) {
        const apiError = toApiError(err);
        if (apiError.kind !== 'abort') setActionError(`修改失败：${apiError.message}`);
        return false;
      } finally {
        markPending(id, false);
      }
    },
    [markPending],
  );

  return {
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
  };
}
