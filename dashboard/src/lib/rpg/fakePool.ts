/** テスト用の偽の Pool。SQL の中身で返す行を決め、呼ばれた SQL を記録する（DB は使わない） */
import type { Pool } from 'pg';

export type FakeHandler = (sql: string, params: any[]) => { rows?: any[]; rowCount?: number } | undefined;

export function fakePool(handler: FakeHandler) {
  const calls: { sql: string; params: any[] }[] = [];
  const query = async (sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    const r = handler(sql, params) ?? {};
    return { rows: r.rows ?? [], rowCount: r.rowCount ?? r.rows?.length ?? 0 };
  };
  const pool = { query, connect: async () => ({ query, release: () => {} }) } as unknown as Pool;
  return { pool, calls };
}
