/**
 * W15 · StatsPanel（统计区的展示组件）
 *
 * 为什么要独立成一个组件：统计区是「一个独立数据区域」在界面上的落点，
 * 它有自己的三态（loading / error / data），和任务列表的三态互不相干。
 * 拆出来之后 TodoPage 只剩「把两个 Hook 的数据分发给对应区域」，圈复杂度也才过得去。
 */

import type { TodoStats } from '../api/todos';

interface StatsPanelProps {
  readonly stats: TodoStats | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
}

export default function StatsPanel({ stats, loading, error, onRetry }: StatsPanelProps) {
  if (loading) {
    return (
      <section className="stats-panel" aria-label="任务统计">
        <p className="stats-panel__state">统计加载中…</p>
      </section>
    );
  }

  if (error !== null) {
    return (
      <section className="stats-panel" aria-label="任务统计">
        <p className="stats-panel__error" role="alert">
          <span>统计加载失败：{error}</span>
          <button className="state-btn" type="button" onClick={onRetry}>
            重试统计
          </button>
        </p>
      </section>
    );
  }

  if (stats === null) return null;

  return (
    <section className="stats-panel" aria-label="任务统计">
      <p className="stats-panel__items">
        <span>
          共 <strong>{stats.total}</strong> 条
        </span>
        <span>
          未完成 <strong>{stats.active}</strong> 条
        </span>
        <span>
          已完成 <strong>{stats.done}</strong> 条
        </span>
      </p>
    </section>
  );
}
