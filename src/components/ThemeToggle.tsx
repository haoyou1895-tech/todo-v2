/**
 * W12 实验 · ThemeToggle（Context 的第一个消费者）
 *
 * 这个组件一行 props 都没有 —— 它不需要知道自己被放在第几层，
 * 只通过 useTheme() 拿到当前主题和切换函数。这就是 Context 的价值：
 * 「谁需要谁自己取」，中间层完全不必知道主题这件事存在。
 *
 * 可访问性说明：按钮的文案必须跟着主题变（切到深色 / 切到浅色），
 * 因为它描述的是「按下去会发生什么」，而不是「现在是什么」；
 * 当前状态交给 aria-pressed 表达，让屏幕阅读器读得出这是开关按钮。
 */

import { useTheme } from './ThemeContext';

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      className="theme-toggle"
      type="button"
      aria-pressed={isDark}
      aria-label={isDark ? '切换到浅色主题' : '切换到深色主题'}
      onClick={toggleTheme}
    >
      {isDark ? '☀️ 切到浅色' : '🌙 切到深色'}
    </button>
  );
}
