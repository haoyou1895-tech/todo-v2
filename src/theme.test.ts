/**
 * W12 实验 · 主题解析的单元测试
 *
 * 为什么主题也要写测试：它的脏数据入口和 todos 是同一个 localStorage，
 * 而这一段代码是「不打开浏览器就看不见」的 —— 主题读错了，页面照样能跑，
 * 只是下次刷新记不住。这种「静默失效」正是测试该管的地方。
 */

import { describe, expect, test } from 'vitest';
import { parseStoredTheme, resolveInitialTheme, themeFromSystem } from './theme';

describe('parseStoredTheme：存储里的值转成合法主题', () => {
  test('存的是 light / dark 时原样返回', () => {
    expect(parseStoredTheme('light')).toBe('light');
    expect(parseStoredTheme('dark')).toBe('dark');
  });

  test('没有记录（null）返回 null，由调用方决定跟随系统', () => {
    expect(parseStoredTheme(null)).toBeNull();
  });

  test('非法值一律返回 null，不猜、不兜底成 light', () => {
    // 'blue' 是别的版本写的；'"dark"' 是被 JSON.stringify 存过一道的；
    // 'Dark' 是大小写不对的；'' 是空串。四种都必须是 null，
    // 否则「没有记录」和「记录无效」就会被混成同一个默认值。
    expect(parseStoredTheme('blue')).toBeNull();
    expect(parseStoredTheme('"dark"')).toBeNull();
    expect(parseStoredTheme('Dark')).toBeNull();
    expect(parseStoredTheme('')).toBeNull();
  });

  test('"undefined" / "null" 这两串字面量不会被当成合法主题', () => {
    // 这两种值在真实环境里出现过：某处把 undefined 直接 setItem 进去了，
    // 读出来就是字符串 'undefined'，然后被当成主题名一路传下去。
    expect(parseStoredTheme('undefined')).toBeNull();
    expect(parseStoredTheme('null')).toBeNull();
  });
});

describe('themeFromSystem：没有记录时跟随系统偏好', () => {
  test('系统深色 → dark，系统浅色 → light', () => {
    expect(themeFromSystem(true)).toBe('dark');
    expect(themeFromSystem(false)).toBe('light');
  });
});

describe('resolveInitialTheme：初始化时的取值优先级', () => {
  test('有合法记录时，记录优先于系统偏好', () => {
    // 用户在深色系统里手动选了浅色，刷新后必须还是浅色
    expect(resolveInitialTheme('light', true)).toBe('light');
    expect(resolveInitialTheme('dark', false)).toBe('dark');
  });

  test('没有记录或记录非法时，跟随系统偏好', () => {
    expect(resolveInitialTheme(null, true)).toBe('dark');
    expect(resolveInitialTheme('blue', false)).toBe('light');
  });
});
