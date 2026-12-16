/**
 * W15 实验 · API 层（src/api/todos.ts）
 *
 * 一句话职责：把「发 HTTP 请求 + 判响应 + 解析 + 校验结构」关在这一个文件里，
 * 组件和 Hook 只关心「成功拿到数据 / 失败拿到一条看得懂的错误」。
 *
 * 三条底线（每一条都对应课件里的一个坑）：
 * 1. fetch 只在「网络层失败」时 reject（断网 / DNS / CORS / abort）；
 *    404 / 500 是 fulfilled —— 必须自己查 res.ok，否则 500 会被当成成功往下走。
 * 2. res.json() 可能抛 SyntaxError（网关返回 HTML 错误页、body 不是 JSON）——
 *    解析失败和网络失败是两类问题，要分开报。
 * 3. `as Todo[]` 只是编译期断言，不做运行时校验 ——
 *    HTTP 200 + 合法 JSON 只保证「能解析」，不保证「结构对」。
 *    这里逐项校验 id / text / completed，宁可主动抛 shape 错误，也不让脏数据进 State。
 */

import type { Todo } from '../todo';

/**
 * 接口基址：构建时由 Vite 注入。
 * 开发时是 '/api'（走 vite proxy 转给本地 Mock server），
 * 生产时也默认 '/api'（同一台服务器既托管静态文件又提供接口，同源，没有 CORS）。
 */
export const API_BASE_URL: string = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/+$/, '');

/**
 * 错误分类。四类常见问题各占一类，外加「超时」和「主动取消」：
 * - network  断网 / 连不上服务器（fetch 抛 TypeError）
 * - http     HTTP 状态非 2xx（404 / 500），靠 res.ok 拦住
 * - business HTTP 200 但业务失败（{ ok: false, error }）
 * - parse    响应体不是合法 JSON（res.json() 抛 SyntaxError）
 * - shape    JSON 能解析，但结构/字段类型不对（运行时校验拦住）
 * - abort    主动取消（AbortController），不是故障，界面不该报错
 */
export type ApiErrorKind = 'network' | 'http' | 'business' | 'parse' | 'shape' | 'abort';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;

  constructor(kind: ApiErrorKind, message: string, status: number | null = null) {
    super(message);
    // 继承内置 Error 后要把 name 改回来，否则日志里全是 "Error"
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

/** 统计接口的返回结构：三个计数都由服务端算好，前端不再自己拼 */
export interface TodoStats {
  readonly total: number;
  readonly active: number;
  readonly done: number;
}

export interface RequestOptions {
  readonly signal?: AbortSignal;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** 单条任务运行时校验：字段全对才返回 Todo，否则返回 null（由调用方决定抛 shape） */
function parseTodo(value: unknown): Todo | null {
  if (!isRecord(value)) return null;

  const { id, text, completed } = value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
  if (typeof text !== 'string' || text.trim() === '') return null;
  if (typeof completed !== 'boolean') return null;

  return { id, text, completed };
}

function parseStats(value: unknown): TodoStats {
  if (!isRecord(value)) {
    throw new ApiError('shape', '统计数据结构不符（应为对象）');
  }

  const { total, active, done } = value;
  if (!isCount(total) || !isCount(active) || !isCount(done)) {
    throw new ApiError('shape', '统计数据结构不符（需 total / active / done 三个非负整数）');
  }

  return { total, active, done };
}

function messageFromBody(data: unknown, fallback: string): string {
  if (isRecord(data) && typeof data.error === 'string' && data.error.trim() !== '') {
    return data.error;
  }
  return fallback;
}

/**
 * 把 catch 里拿到的 unknown 收窄成 ApiError。
 * 这是 TypeScript strict 下每个 catch 的第一件事：
 * catch (err) 的 err 是 unknown，直接读 err.message 编译不过（也不是安全做法）。
 */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new ApiError('abort', '请求已取消');
  }
  if (err instanceof SyntaxError) {
    return new ApiError('parse', '返回内容不是合法 JSON');
  }
  if (err instanceof TypeError) {
    // fetch 在断网 / 拒绝连接 / CORS 拦截时抛的是 TypeError: Failed to fetch
    return new ApiError('network', '网络异常：无法连接到服务器');
  }
  return new ApiError('network', err instanceof Error ? err.message : '请求失败');
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new ApiError('parse', '返回内容不是合法 JSON', res.status);
  }
}

async function httpError(res: Response): Promise<ApiError> {
  let detail = '';
  try {
    const data: unknown = await res.json();
    detail = messageFromBody(data, '');
  } catch {
    // 响应体不是 JSON（比如网关的 HTML 错误页）：保留带状态码的通用文案
  }
  // 状态码永远放在文案最前面：用户和日志第一眼就能分清「HTTP 错误」还是「网络/解析错误」
  const message = detail === '' ? `HTTP ${res.status}：服务器返回错误` : `HTTP ${res.status}：${detail}`;
  return new ApiError('http', message, res.status);
}

/**
 * 统一请求通道。
 * 顺序很重要：先看 res.ok（HTTP 错误），再解析 body（parse / business），
 * 否则一个 500 返回 HTML 时，会被误报成「JSON 解析失败」。
 */
async function request<T>(path: string, init: RequestInit, options: RequestOptions): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, { ...init, signal: options.signal });
  } catch (err) {
    throw toApiError(err);
  }

  if (!res.ok) {
    throw await httpError(res);
  }

  // 204 No Content（DELETE 成功）：没有响应体，不能走 res.json()
  if (res.status === 204) {
    return undefined as T;
  }

  const data = await readJson(res);
  if (isRecord(data) && data.ok === false) {
    throw new ApiError('business', messageFromBody(data, '业务处理失败'));
  }
  return data as T;
}

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' } as const;

/** GET /api/todos —— 列表逐项校验，任何一项不合法都整批拒收（不让半截脏数据进 State） */
export async function fetchTodos(options: RequestOptions = {}): Promise<Todo[]> {
  const data = await request<unknown>('/todos', { headers: { Accept: 'application/json' } }, options);

  if (!Array.isArray(data)) {
    throw new ApiError('shape', '返回数据结构不符：应为任务数组');
  }

  const list: unknown[] = data;
  const result: Todo[] = [];
  for (const item of list) {
    const todo = parseTodo(item);
    if (todo === null) {
      throw new ApiError('shape', '返回数据结构不符：存在非法任务项');
    }
    result.push(todo);
  }
  return result;
}

/** GET /api/stats */
export async function fetchStats(options: RequestOptions = {}): Promise<TodoStats> {
  const data = await request<unknown>('/stats', { headers: { Accept: 'application/json' } }, options);
  return parseStats(data);
}

/** POST /api/todos —— 新建，返回服务端落库后的那条（id 以服务端为准） */
export async function createTodo(text: string, options: RequestOptions = {}): Promise<Todo> {
  const data = await request<unknown>(
    '/todos',
    { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ text }) },
    options,
  );
  const todo = parseTodo(data);
  if (todo === null) {
    throw new ApiError('shape', '返回数据结构不符：新建结果不是合法任务');
  }
  return todo;
}

/** PUT /api/todos/:id —— 局部字段更新（complete 切换 / 文本修改共用） */
export async function updateTodo(
  id: number,
  patch: { readonly text?: string; readonly completed?: boolean },
  options: RequestOptions = {},
): Promise<Todo> {
  const data = await request<unknown>(
    `/todos/${id}`,
    { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(patch) },
    options,
  );
  const todo = parseTodo(data);
  if (todo === null) {
    throw new ApiError('shape', '返回数据结构不符：更新结果不是合法任务');
  }
  return todo;
}

/** DELETE /api/todos/:id —— 成功返回 204（无响应体） */
export async function deleteTodo(id: number, options: RequestOptions = {}): Promise<void> {
  await request<void>(`/todos/${id}`, { method: 'DELETE' }, options);
}
