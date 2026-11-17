/**
 * W12 实验 · 主题的类型与「脏值入口」
 *
 * 为什么主题也要单独一个纯函数文件，而不是在 Provider 里写两行 if：
 * W9 定下的规矩是「脏数据入口必须是一个能单独测的函数」。主题的脏值入口和 todos 是同一个
 * —— localStorage。里面的值可能是用户手改的、别的版本写的、甚至是字符串 "undefined"。
 * 把这层判断放进组件，就等于让它变成「只有打开浏览器才能验」的东西；放进纯函数，
 * 就能用 5 条断言钉住，和 W9 那 43 条测试享受同一种保护。
 */

/** 主题只有两种状态。用联合类型而不是 string：写错值在编译期就报错 */
export type Theme = 'light' | 'dark';

/** localStorage 的 key。抽成常量，避免读写两处各写一遍字符串导致拼错 */
export const THEME_STORAGE_KEY = 'theme';

/**
 * 脏数据入口：把 localStorage 读到的原始字符串转成 Theme，无效一律返回 null。
 *
 * 返回 null 而不是默认 'light'，是为了把「没有记录」和「记录是 light」区分开 ——
 * 前者要跟随系统偏好，后者必须尊重用户上次的选择。这两件事混成一个默认值，
 * 就会出现「用户明明选了浅色，换台深色系统的电脑又被翻成深色」的怪现象。
 *
 * 注意这里不做 trim、不做大小写兼容：存进去是什么由我们自己决定，
 * 放宽匹配只会让「非法值」更难被发现。真要兼容历史数据，应该写迁移函数，而不是让校验器变松。
 */
export function parseStoredTheme(raw: string | null): Theme | null {
  if (raw === 'light' || raw === 'dark') return raw;
  return null;
}

/**
 * 没有存储记录时跟随系统偏好。
 *
 * 参数用 boolean 而不是在函数里读 window.matchMedia，是为了让它保持纯函数、可单测。
 * 读系统偏好的动作留给调用方（Provider）去做 —— 纯函数不碰环境，这是 W9 就定下的边界。
 */
export function themeFromSystem(prefersDark: boolean): Theme {
  return prefersDark ? 'dark' : 'light';
}

/** 初始化时的取值顺序：存储记录优先，没有才跟随系统 */
export function resolveInitialTheme(raw: string | null, prefersDark: boolean): Theme {
  return parseStoredTheme(raw) ?? themeFromSystem(prefersDark);
}
