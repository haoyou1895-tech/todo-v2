/**
 * W13 实验 · 应用外壳（路由 + 导航）
 *
 * 职责只有三件：
 * 1. 提供路由运行环境（BrowserRouter）；
 * 2. 维护「顶部导航 + 页面出口」这个骨架 —— 导航放在 <Routes> 外面，
 *    这样切页时它不参与卸载，不需要在每个页面里重复一遍；
 * 3. 建立 URL 与页面组件的映射（三个 Route）。
 *
 * 一件刻意不放在这里的事：ThemeProvider。
 * 它挂在 main.tsx 里、包在整个 App 外面。这样路由怎么切，Provider 都不会重新挂载，
 * 主题的 useState 与 Effect 也不会重跑 —— 后面的验证会专门证明这一点。
 */

import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import HomePage from './pages/HomePage';
import TodoPage from './pages/TodoPage';
import ArchivePage from './pages/ArchivePage';
import NotFoundPage from './pages/NotFoundPage';
import { PATHS } from './routes';

export default function App() {
  return (
    <BrowserRouter>
      {/* 导航：站内跳转一律 NavLink，靠 isActive 拿到当前匹配状态 */}
      <nav className="app-nav">
        {/* to="/" 必须加 end，否则它会匹配所有以 / 开头的路径，永远处于高亮态 */}
        <NavLink className={({ isActive }) => (isActive ? 'app-nav__link is-active' : 'app-nav__link')} to={PATHS.home} end>
          首页
        </NavLink>
        <NavLink className={({ isActive }) => (isActive ? 'app-nav__link is-active' : 'app-nav__link')} to={PATHS.todos}>
          Todo 列表
        </NavLink>
        {/* W14：第三个导航项。加在导航里而不是只给个 URL，是为了让「两页状态互不干扰」能被点出来验证 */}
        <NavLink className={({ isActive }) => (isActive ? 'app-nav__link is-active' : 'app-nav__link')} to={PATHS.archive}>
          归档区
        </NavLink>
      </nav>

      <Routes>
        <Route path={PATHS.home} element={<HomePage />} />
        <Route path={PATHS.todos} element={<TodoPage />} />
        <Route path={PATHS.archive} element={<ArchivePage />} />
        {/* 兜底：没有这一条，未知路径会渲染成空白页且控制台不报错 */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
