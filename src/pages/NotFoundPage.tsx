/**
 * W13 实验 · 404 兜底页（路由 "*"）
 *
 * 为什么必须有它：没有 path="*" 时，未知路径匹配不到任何 Route，
 * 页面是一片空白 + 控制台零报错 —— 这是最难查的一类「坏」，
 * 因为它什么都不告诉你。兜底页把「走错了」变成一句人话。
 *
 * 顺手做了两件事：
 * 1. 显示当前路径（useLocation），出问题时能把 URL 直接贴出来，不用问「你访问的哪个地址」。
 * 2. 用 NavLink 回首页 —— 和 App 顶部导航同一套写法，不重复造一个按钮。
 */

import { NavLink, useLocation } from 'react-router-dom';
import { PATHS } from '../routes';

export default function NotFoundPage() {
  const { pathname } = useLocation();

  return (
    <section className="page-card page-card--404">
      <p className="page-card__code">404</p>
      <h1 className="page-card__title">这个路径没有对应的页面</h1>
      <p className="page-card__desc">
        你访问的是 <code className="page-card__path">{pathname}</code>，但路由里只有 <code>/</code> 与 <code>/todos</code>。
      </p>
      <NavLink className="page-card__cta" to={PATHS.home}>
        回到首页
      </NavLink>
    </section>
  );
}
