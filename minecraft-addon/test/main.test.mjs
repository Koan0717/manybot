/**
 * アドオン（scripts/main.js）の動きを場面ごとに記録し、スナップショット（main_snapshot.json）と比べる。
 * ファイルを分けるなどのリファクタリングの前後で、送る内容・チャット・画面・アイテムの出し入れが変わらないことを確かめる。
 *
 *   npm test                      （minecraft-addon で）
 *   UPDATE_SNAPSHOT=1 npm test    スナップショットを作り直す（リファクタリング前だけ）
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { runAll } from './scenarios.mjs';

const SNAPSHOT = new URL('./main_snapshot.json', import.meta.url);
const actual = await runAll();

if (process.env.UPDATE_SNAPSHOT) {
  writeFileSync(SNAPSHOT, JSON.stringify(actual, null, 1) + '\n');
}
const expected = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));

test('場面の一覧が同じ', () => {
  assert.deepEqual(Object.keys(actual), Object.keys(expected));
});

for (const name of Object.keys(expected)) {
  test(name, () => {
    const a = actual[name] ?? [];
    const e = expected[name];
    for (let i = 0; i < Math.max(a.length, e.length); i++) {
      assert.deepEqual(a[i], e[i], `${i} 番目の記録が違う`);
    }
  });
}
