/**
 * W12 实验 · ThemeContext（Provider + useTheme）
 *
 * 为什么主题该进 Context，而不是继续用 props 往下传：
 * 主题的消费者不在同一层 —— 切换按钮在头部、列表项的样式在第三层、以后可能还有弹窗 / 图表。
 * 用 props 传，等于让中间那些「根本不关心主题」的组件也要多接一个参数、再原样往下递。
 * Context 解决的就是这种「跨层级、且与中间组件无关」的数据。
 *
 * 反过来说，todos 不该进 Context：它只有 TodoApp 一个持有者，向下走的每一层都真的要用它，
 * 用 props 显式传反而更清楚「谁改了数据」。判断标准不是「能不能用 Context」，
 * 而是「这个数据要不要跳过中间层」—— 要，才用 Context。
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { resolveInitialTheme, THEME_STORAGE_KEY, type Theme } from '../theme';

interface ThemeContextValue {
  readonly theme: Theme;
  readonly setTheme: (theme: Theme) => void;
  readonly toggleTheme: () => void;
}

/**
 * 默认值给 null，而不是给一个「假的主题对象」。
 * 给默认对象的话，组件一旦漏写 Provider 也能跑起来 —— 代价是它永远停在默认主题，
 * 而且不报错，你会以为 Context 生效了。给 null 才能让 useTheme 在漏包 Provider 时立刻炸掉。
 */
const ThemeContext = createContext<ThemeContextValue | null>(null);

/** 读系统偏好。放在组件外：它不依赖任何 React 状态，没必要每次渲染重建 */
function prefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }: { readonly children: ReactNode }) {
  /**
   * 惰性初始化：只在首次挂载时读一次 localStorage。
   * 写成 useState(resolveInitialTheme(localStorage.getItem(...))) 会在每次渲染都读一遍存储、
   * 解析一遍，结果还被丢掉 —— 白跑，且掩盖了「这是一次性初始化」的语义。
   */
  const [theme, setTheme] = useState<Theme>(() =>
    resolveInitialTheme(localStorage.getItem(THEME_STORAGE_KEY), prefersDark()),
  );

  /**
   * 只留一个 Effect，让它同时负责「同步到 DOM」和「写回存储」。
   *
   * 为什么不是两个 Effect：课件里说的「双 Effect 覆盖」指的是
   * 「一个 Effect 负责读、另一个负责写」，首次加载时读的那次 setState 会触发写的那次，
   * 用初始空值把存储里的真数据覆盖掉。这里读的动作在惰性初始化里（根本不在 Effect 里），
   * 所以不存在覆盖窗口 —— 这个 Effect 只在 theme 变了之后写，写的一定是当前真正的 theme。
   *
   * 依赖必须是 [theme]：漏了它，切主题后存储不更新；写成 [] 则只在挂载时写一次，
   * 等于把 localStorage 变成「只记录首次打开时的主题」。
   */
  useEffect(() => {
    // ① 同步到 <html data-theme>：CSS 变量靠它切换，整页配色一次改完
    document.documentElement.dataset.theme = theme;
    // ② 写回存储：刷新后还能记住
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  /** 直接设定（以后要做「跟随系统 / 浅色 / 深色」三态时，这里已有入口） */
  const handleSetTheme = useCallback((next: Theme) => {
    setTheme(next);
  }, []);

  /** 切换：函数式更新，不读闭包里的 theme，回调引用才能永远稳定 */
  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  /**
   * value 必须 memo。
   * 不 memo 的话，Provider 每次渲染都会造一个新对象，即使 theme 没变，
   * 所有 useContext 的组件也全部重渲染 —— 这跟「Provider 里写 value={{ theme }}」是同一个坑。
   */
  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme: handleSetTheme, toggleTheme }),
    [theme, handleSetTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * 自定义 Hook：把「useContext + 空值检查」封起来。
 * 好处有两个：① 调用方不用 import Context 本身，Provider 的实现可以改；
 * ② 漏包 Provider 时报的是「useTheme 必须在 ThemeProvider 内使用」，
 *    而不是让人对着一个 null 猜是哪里来的。
 */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (context === null) {
    throw new Error('useTheme 必须在 <ThemeProvider> 内使用：请检查组件树外层是否包了 Provider');
  }
  return context;
}
