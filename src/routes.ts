/**
 * W13 · 路由路径的单一来源
 *
 * 起因是一次实测：把导航里的 to 从 /todos 写成 /todoss，npx tsc --noEmit 与 npm run build
 * 双双通过（EXIT=0），因为 path / to 在类型上就是 string，编译器没有依据判断它对不对。
 * 这个错误只会在「用户点下去、并且恰好发现页面变成了 404」时暴露 —— 属于静默错误。
 *
 * 所以不抽离路由配置（三个路由不值一个路由表），只抽离「路径字符串」：
 * Routes 的 path 与导航的 to 都读这里，同一个字符串只写一遍。
 * 它拦不住拼错（TS 依然不会报错），但把「两处必须同步」降成「一处」，剩下的交给断言。
 */
export const PATHS = {
  home: '/',
  todos: '/todos',
  /** W14 新增：演示页，用来验证「同一个 Hook 两次调用 = 两份独立状态」 */
  archive: '/archive',
} as const;
