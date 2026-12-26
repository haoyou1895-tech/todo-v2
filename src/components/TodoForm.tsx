/**
 * W11 实验 · TodoForm（受控输入 + 表单提交）
 *
 * 两个设计决定：
 * 1. 输入框是「受控组件」：value 来自 State，用户每敲一个字都走 onChange → setText。
 *    这和 V3 的 input.value 直接读 DOM 是两种世界观：V3 里 state 和 DOM 各存一份，谁真谁假说不清。
 * 2. 用 <form onSubmit> 而不是给按钮挂 onClick：回车也能提交，且键盘用户不需要先点到按钮。
 *    V3 那版只监听了按钮 click，回车是没反应的 —— 这不是「重构顺手加的」，是我自己补的可用性问题。
 *
 * 清空输入框的时机：只有 onAdd 返回 true 才清空。
 * 这是业务规则「纯空白 / 超长不入库」在 UI 层的表现：输入非法时保留用户已输入的内容，不让人重打一遍。
 *
 * W15：onAdd 变成异步（POST /api/todos 要等服务器回话）。
 * - 按钮在 submitting 时 disabled：这是「防重复提交」的界面层；
 * - handleSubmit 里再判一次 submitting：按钮被 disabled 拦不住的「回车提交」也要挡（双保险）。
 */

import { useState, type FormEvent, type RefObject } from 'react';

interface TodoFormProps {
  /** 由父组件决定这条能不能入库：同步返回（本地 Hook）或 Promise（POST 请求）都接受 */
  readonly onAdd: (text: string) => boolean | Promise<boolean>;
  /** 父组件持有输入框引用，添加成功后把光标送回来（ref 透传，不用 DOM 查询） */
  readonly inputRef: RefObject<HTMLInputElement | null>;
  /** 新增请求在途：按钮禁用 + 文案变「添加中…」 */
  readonly submitting?: boolean;
}

export default function TodoForm({ onAdd, inputRef, submitting = false }: TodoFormProps) {
  const [text, setText] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    // 不 preventDefault 的话，浏览器会真的把表单提交走，页面直接刷新、State 全丢
    event.preventDefault();
    if (submitting) return;

    const ok = await onAdd(text);
    if (ok) setText('');
  }

  return (
    <form
      className="todo-input-area"
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <input
        ref={inputRef}
        className="todo-input-area__input"
        type="text"
        value={text}
        placeholder="请输入待办内容（最多 100 字）"
        aria-label="待办内容"
        onChange={(event) => setText(event.target.value)}
      />
      <button className="todo-input-area__btn" type="submit" disabled={submitting}>
        {submitting ? '添加中…' : '添加'}
      </button>
    </form>
  );
}
