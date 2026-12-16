/**
 * W15 实验 · useStats（统计区的独立 Hook）
 *
 * 为什么不让 useTodos 顺手把 stats 也拉了：
 * 「任务列表」和「统计」来自两个接口，一个失败另一个还能单独显示 ——
 * 满足这三个条件就是两个独立数据区域，各用各的三态。
 * 如果合成一个 loading/error，stats 一挂，整个页面就空白了。
 *
 * 用同一个超时 / 清理 / 重试模式，但状态完全独立：互相不读写对方的 state。
 *
 * revision 参数：来自 useTodos 的「写操作版本号」。它变化时本 Hook 重新拉一次统计
 * （否则添加 / 删除任务后统计区还是旧数字 —— 线上验证时抓到的）。两个 Hook 的 state 仍然独立。
 */

import { useCallback, useEffect, useState } from 'react';
import { fetchStats, toApiError, type TodoStats } from '../api/todos';
import { REQUEST_TIMEOUT_MS } from './useTodos';

export interface UseStatsResult {
  readonly stats: TodoStats | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly retry: () => void;
}

export function useStats(revision: number = 0): UseStatsResult {
  const [stats, setStats] = useState<TodoStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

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
        const data = await fetchStats({ signal: controller.signal });
        if (disposed || controller.signal.aborted) return;
        setStats(data);
      } catch (err) {
        if (disposed) return;
        if (timedOut) {
          setError(`请求超时（超过 ${REQUEST_TIMEOUT_MS / 1000} 秒）`);
          return;
        }
        const apiError = toApiError(err);
        if (apiError.kind === 'abort') return;
        setError(apiError.message);
      } finally {
        clearTimeout(timeoutId);
        if (!disposed) setLoading(false);
      }
    }

    void load();

    return () => {
      disposed = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [reloadCount, revision]);

  const retry = useCallback(() => {
    setReloadCount((count) => count + 1);
  }, []);

  return { stats, loading, error, retry };
}
