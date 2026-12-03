// テストで使う差し替え部品。アニメーションやグラフは中身（渡されたデータ）が分かる形で描画する。
import { createElement, forwardRef } from 'react';

const ANIMATION_PROPS = ['initial', 'animate', 'exit', 'transition', 'whileHover', 'whileTap', 'whileInView', 'layout', 'layoutId', 'variants'];

export const framerMotion = () => {
  const cache: Record<string, any> = {};
  const motion = new Proxy({}, {
    get: (_, tag: string) => {
      cache[tag] ??= forwardRef((props: any, ref) => {
        const rest: any = {};
        for (const k of Object.keys(props)) if (!ANIMATION_PROPS.includes(k)) rest[k] = props[k];
        return createElement(tag, { ...rest, ref });
      });
      return cache[tag];
    },
  });
  return { motion, AnimatePresence: ({ children }: any) => children };
};

export const recharts = () => ({
  ResponsiveContainer: ({ children }: any) => <div data-recharts="container">{children}</div>,
  PieChart: ({ children }: any) => <div data-recharts="pie-chart">{children}</div>,
  Pie: ({ data, children }: any) => <div data-recharts="pie" data-values={JSON.stringify(data)}>{children}</div>,
  Cell: ({ fill }: any) => <span data-cell={fill} />,
  Tooltip: () => null,
  Legend: () => null,
});

export const toastCalls: string[] = [];
export const hotToast = () => {
  const toast: any = (m: string) => toastCalls.push(`toast:${m}`);
  toast.success = (m: string) => toastCalls.push(`success:${m}`);
  toast.error = (m: string) => toastCalls.push(`error:${m}`);
  return { toast, default: toast, Toaster: () => null };
};

/** fetch の差し替え。URL とメソッドごとの応答を渡し、呼ばれた内容を記録する。 */
export function mockFetch(routes: Record<string, (body: any) => { status?: number; json: any }>) {
  const calls: { method: string; url: string; body: any }[] = [];
  (globalThis as any).fetch = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const handler = routes[`${method} ${url}`];
    if (!handler) throw new Error(`想定していない通信: ${method} ${url}`);
    const { status = 200, json } = handler(body);
    return { ok: status < 400, status, json: async () => json } as Response;
  };
  return calls;
}
