/**
 * 種つきの乱数（mulberry32）。状態は1つの数なので、対戦の記録（JSON）にそのまま保存できる。
 * サーバーとブラウザで同じ列が出る。
 */
export class SeededRng {
  state: number;
  constructor(state: number) {
    this.state = state >>> 0;
  }
  /** 0 以上 1 未満 */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
