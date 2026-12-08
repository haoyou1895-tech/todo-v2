/**
 * W13 实验 · 首页（路由 "/"）
 *
 * 只做一件事：告诉人「这是什么、去哪」，然后把站内跳转交给 <Link>。
 *
 * 两个刻意的选择：
 * 1. 站内跳转一律用 <Link>，不用 <a href>。用 <a> 会让浏览器整页导航，
 *    React 组件树被卸载重建 —— 内存里的状态（比如 Todos）当场清零。
 * 2. 这里读一次 useTheme()，读到的不是颜色，而是「文案要写深色还是浅色」。
 *    它能读到，本身就说明 ThemeProvider 挂在 Routes 外面（跨页不重新挂载）。
 */

import { Link } from 'react-router-dom';
import { useTheme } from '../components/ThemeContext';
import { PATHS } from '../routes';

export default function HomePage() {
  const { theme } = useTheme();

  return (
    <section className="page-card">
      <h1 className="page-card__title">Todo 列表 · V4.0 RC</h1>
      <p className="page-card__theme-hint">
        当前主题：{theme === 'dark' ? '深色 dark' : '浅色 light'}（首页也能读到，说明 Provider 在 Routes 外面）
      </p>

      <p className="page-card__desc">本周从「单页 Todo」升级成「多页应用」，功能一行没重写，只补了路由此前没有的东西：路径与页面的映射。</p>

      <ul className="page-card__list">
        <li>
          <code>/</code> → 本页（HomePage）
        </li>
        <li>
          <code>/todos</code> → Todo 页面（原 App 根组件整体迁入，状态与 localStorage 持久化原样保留）
        </li>
        <li>
          <code>/archive</code> → 归档演示页（W14 新增：调同一个 useTodos，但状态与 /todos 互不相干，纯内存）
        </li>
        <li>
          <code>*</code> → 404 兜底页（未匹配的路径不再白屏）
        </li>
      </ul>

      {/* 站内跳转用 Link：只换 URL 与视图，不整页刷新 */}
      <Link className="page-card__cta" to={PATHS.todos}>
        进入 Todo 页面 →
      </Link>

      {/* 外部链接仍然用 <a>：它本来就不归 React Router 管 */}
      <p className="page-card__foot">
        仓库：<a href="https://github.com/haoyou1895-tech/todo-v2">haoyou1895-tech/todo-v2</a>
      </p>
    </section>
  );
}
