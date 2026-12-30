/**
 * 魔導闘技場コロシアム（Colosseum）の純粋ロジック（DOM / DB 非依存）。
 * - 6段階ランク昇格チャレンジ（ブロンズ〜グランドマスター）
 * - 1日5回挑戦、3連勝で次ランク昇格、初回昇格で「闘技の証」＋通貨
 */
import { SeededRng } from './battle/rng';
import { estimateAttackSpellScore, estimateHealSpellScore, type EndgameFighter } from './endgame';

export const COLOSSEUM_DAILY_LIMIT = 5;
export const COLOSSEUM_WINS_TO_PROMOTE = 3;

export interface ColosseumRankDef {
  id: string;
  name: string;
  color: string;
  rec_lv: number;
  champion_name: string;
  hp: number;
  atk: number;
  def: number;
  mag: number;
  spd: number;
  win_currency: number;
  win_points: number;
  first_crests: number;
  first_currency: number;
}

export const COLOSSEUM_RANKS: ColosseumRankDef[] = [
  {
    id: 'bronze',
    name: 'ブロンズ',
    color: '#d97706',
    rec_lv: 18,
    champion_name: '見習い剣士カイル',
    hp: 150,
    atk: 28,
    def: 14,
    mag: 20,
    spd: 14,
    win_currency: 120,
    win_points: 20,
    first_crests: 2,
    first_currency: 400,
  },
  {
    id: 'silver',
    name: 'シルバー',
    color: '#cbd5e1',
    rec_lv: 24,
    champion_name: '銀翼の魔導士リナ',
    hp: 210,
    atk: 34,
    def: 19,
    mag: 32,
    spd: 18,
    win_currency: 180,
    win_points: 35,
    first_crests: 2,
    first_currency: 650,
  },
  {
    id: 'gold',
    name: 'ゴールド',
    color: '#facc15',
    rec_lv: 30,
    champion_name: '黄金騎士ガウェイン',
    hp: 290,
    atk: 44,
    def: 26,
    mag: 36,
    spd: 22,
    win_currency: 250,
    win_points: 55,
    first_crests: 3,
    first_currency: 1000,
  },
  {
    id: 'platinum',
    name: 'プラチナ',
    color: '#38bdf8',
    rec_lv: 36,
    champion_name: '白銀の星詠みセレス',
    hp: 370,
    atk: 50,
    def: 31,
    mag: 52,
    spd: 27,
    win_currency: 340,
    win_points: 80,
    first_crests: 3,
    first_currency: 1400,
  },
  {
    id: 'master',
    name: 'マスター',
    color: '#c084fc',
    rec_lv: 42,
    champion_name: '深淵の双剣士レオン',
    hp: 460,
    atk: 62,
    def: 37,
    mag: 56,
    spd: 33,
    win_currency: 450,
    win_points: 110,
    first_crests: 4,
    first_currency: 2000,
  },
  {
    id: 'grandmaster',
    name: 'グランドマスター',
    color: '#fde047',
    rec_lv: 48,
    champion_name: '伝説の賢王エリシア',
    hp: 580,
    atk: 74,
    def: 44,
    mag: 72,
    spd: 40,
    win_currency: 600,
    win_points: 150,
    first_crests: 5,
    first_currency: 3000,
  },
];

export interface ColosseumMatchResult {
  win: boolean;
  turns: number;
  remaining_hp: number;
  foe_remaining_hp: number;
  logs: string[];
}

export function simulateColosseumMatch(fighter: EndgameFighter, rank: ColosseumRankDef, seed: number): ColosseumMatchResult {
  const rng = new SeededRng(seed);
  let pHp = fighter.maxhp;
  let pMp = fighter.maxmp;
  let fHp = rank.hp;
  let pAtkBuff = 0;
  let pDefBuff = 0;
  let fDebuff = 0;
  let endureUsed = false;
  const logs: string[] = [`${rank.name}級 チャンピオン「${rank.champion_name}」との対決！`];

  const atkSpells = fighter.spells
    .filter((s) => s.kind === 'attack')
    .sort((a, b) => estimateAttackSpellScore(b, fighter, rank.def, 0.7) - estimateAttackSpellScore(a, fighter, rank.def, 0.7));
  const healSpells = fighter.spells
    .filter((s) => s.kind === 'heal')
    .sort((a, b) => estimateHealSpellScore(b, fighter) - estimateHealSpellScore(a, fighter));

  let turns = 0;
  for (let t = 1; t <= 25 && pHp > 0 && fHp > 0; t++) {
    turns = t;
    const pSpd = fighter.spd * (t === 1 ? 1 + fighter.first_strike_bonus : 1);
    const pFirst = pSpd >= rank.spd;

    const doPlayer = () => {
      if (pHp <= 0 || fHp <= 0) return;
      const pAtkMult = pAtkBuff > 0 ? 1.2 : 1;
      const fDefMult = fDebuff > 0 ? 0.8 : 1;
      const healSp = pHp < fighter.maxhp * 0.4 ? healSpells.find((s) => pMp >= s.mp) : undefined;
      const atkSp = atkSpells.find((s) => pMp >= s.mp);
      if (healSp) {
        pMp -= healSp.mp;
        const baseHeal = Math.round((healSp.power + fighter.mag * 0.6) * fighter.heal_rate);
        const pctHeal = healSp.self_heal_pct ? Math.round(fighter.maxhp * healSp.self_heal_pct * fighter.heal_rate) : 0;
        const heal = baseHeal + pctHeal;
        pHp = Math.min(fighter.maxhp, pHp + heal);
        if (healSp.self_buff === 'atk') pAtkBuff = Math.max(pAtkBuff, 3);
        if (healSp.self_buff === 'def') pDefBuff = Math.max(pDefBuff, 3);
        logs.push(`T${t}: ${fighter.name}の${healSp.name}（HP+${heal}）`);
      } else if (atkSp) {
        pMp -= atkSp.mp;
        let dmg = atkSp.hybrid
          ? Math.max(
              5,
              Math.round(
                (atkSp.power + fighter.atk * (atkSp.atk_scale ?? 0.6) + fighter.mag * (atkSp.mag_scale ?? 0.6) - rank.def * (atkSp.def_scale ?? 0.35) * fDefMult) *
                  pAtkMult *
                  (0.9 + rng.next() * 0.2)
              )
            )
          : Math.max(
              5,
              Math.round(
                (atkSp.power + fighter.mag * (atkSp.mag_scale ?? 0.7) - rank.def * (atkSp.def_scale ?? 0.25) * fDefMult) *
                  pAtkMult *
                  (0.9 + rng.next() * 0.2)
              )
            );
        if (atkSp.pct_hp) {
          const rawPct = Math.max(1, Math.round(fHp * atkSp.pct_hp));
          const cap = Math.max(1, Math.round(rank.hp * 0.2));
          dmg += Math.min(rawPct, cap);
        }
        fHp = Math.max(0, fHp - dmg);
        if (atkSp.self_heal_pct) pHp = Math.min(fighter.maxhp, pHp + Math.round(fighter.maxhp * atkSp.self_heal_pct * fighter.heal_rate));
        if (atkSp.self_buff === 'def') pDefBuff = Math.max(pDefBuff, 3);
        if (atkSp.self_buff === 'atk') pAtkBuff = Math.max(pAtkBuff, 3);
        if (atkSp.debuff) fDebuff = Math.max(fDebuff, 3);
        logs.push(`T${t}: ${fighter.name}の${atkSp.name}！ ${dmg} ダメージ！`);
      } else {
        const dmg = Math.max(4, Math.round((fighter.atk * pAtkMult - rank.def * 0.4 * fDefMult) * (0.9 + rng.next() * 0.2)));
        fHp = Math.max(0, fHp - dmg);
        logs.push(`T${t}: ${fighter.name}の攻撃！ ${dmg} ダメージ。`);
      }
    };

    const doFoe = () => {
      if (pHp <= 0 || fHp <= 0) return;
      const fAtkMult = fDebuff > 0 ? 0.8 : 1;
      const pDefMult = pDefBuff > 0 ? 0.8 : 1;
      const isMagic = rng.next() < 0.4;
      const raw = isMagic ? rank.mag * 0.95 - fighter.def * 0.3 : rank.atk - fighter.def * 0.45;
      const dmg = Math.max(4, Math.round(raw * fAtkMult * pDefMult * (0.9 + rng.next() * 0.2)));
      pHp = Math.max(0, pHp - dmg);
      logs.push(`T${t}: ${rank.champion_name}の${isMagic ? '魔導撃' : '斬撃'}！ ${dmg} ダメージ。`);
      if (pHp === 0 && fighter.endure_once && !endureUsed) {
        pHp = 1;
        endureUsed = true;
        logs.push(`T${t}: 土の不動で HP1 で踏みとどまった！`);
      }
    };

    if (pFirst) {
      doPlayer();
      doFoe();
    } else {
      doFoe();
      doPlayer();
    }
    if (pAtkBuff > 0) pAtkBuff--;
    if (pDefBuff > 0) pDefBuff--;
    if (fDebuff > 0) fDebuff--;
  }

  const win = fHp <= 0 || (pHp > 0 && pHp / fighter.maxhp >= fHp / rank.hp);
  logs.push(win ? `勝利！ ${rank.champion_name}を打ち倒した！` : `敗北…… ${rank.champion_name}に惜しくも敗れた。`);
  return { win, turns, remaining_hp: pHp, foe_remaining_hp: fHp, logs: logs.slice(-14) };
}

export type ColosseumMove =
  | { kind: 'attack' }
  | { kind: 'guard' }
  | { kind: 'spell'; spell_id: string }
  | { kind: 'surrender' };

export interface ColosseumTurnEvent {
  side: 'player' | 'foe';
  kind: 'attack' | 'spell' | 'heal' | 'guard' | 'surrender' | 'endure';
  name: string;
  amount: number;
  text: string;
}

export interface ColosseumActiveBattle {
  v: 1;
  seed: number;
  rank_idx: number;
  champion_name: string;
  turn: number;
  p_hp: number;
  p_maxhp: number;
  p_mp: number;
  p_maxmp: number;
  f_hp: number;
  f_maxhp: number;
  p_atk_buff: number;
  p_def_buff: number;
  f_debuff: number;
  endure_used: boolean;
  last_events: ColosseumTurnEvent[];
  logs: string[];
}

export function createColosseumBattle(fighter: EndgameFighter, rankIdx: number, seed: number): ColosseumActiveBattle {
  const idx = Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, Math.floor(rankIdx || 0)));
  const rank = COLOSSEUM_RANKS[idx];
  return {
    v: 1,
    seed,
    rank_idx: idx,
    champion_name: rank.champion_name,
    turn: 1,
    p_hp: fighter.maxhp,
    p_maxhp: fighter.maxhp,
    p_mp: fighter.maxmp,
    p_maxmp: fighter.maxmp,
    f_hp: rank.hp,
    f_maxhp: rank.hp,
    p_atk_buff: 0,
    p_def_buff: 0,
    f_debuff: 0,
    endure_used: false,
    last_events: [],
    logs: [`${rank.name}級 チャンピオン「${rank.champion_name}」との手動対決が開始！`],
  };
}

export function resolveColosseumTurn(
  battle: ColosseumActiveBattle,
  fighter: EndgameFighter,
  move: ColosseumMove
): {
  battle: ColosseumActiveBattle;
  finished: boolean;
  win: boolean;
  events: ColosseumTurnEvent[];
  error?: string;
} {
  const next: ColosseumActiveBattle = structuredClone(battle);
  const rank = COLOSSEUM_RANKS[Math.min(COLOSSEUM_RANKS.length - 1, Math.max(0, next.rank_idx))];
  const rng = new SeededRng(next.seed);
  const events: ColosseumTurnEvent[] = [];

  if (move.kind === 'surrender') {
    const ev: ColosseumTurnEvent = { side: 'player', kind: 'surrender', name: 'こうさん', amount: 0, text: `${fighter.name}は試合を棄権した。` };
    events.push(ev);
    next.logs.push(ev.text);
    next.p_hp = 0;
    next.last_events = events;
    next.logs = next.logs.slice(-14);
    next.seed = rng.state;
    return { battle: next, finished: true, win: false, events };
  }

  let selectedSpell: EndgameFighter['spells'][number] | undefined;
  if (move.kind === 'spell') {
    selectedSpell = fighter.spells.find((s) => s.id === move.spell_id);
    if (!selectedSpell) return { battle: next, finished: false, win: false, events: [], error: 'その魔法は覚えていません' };
    if (next.p_mp < selectedSpell.mp) return { battle: next, finished: false, win: false, events: [], error: 'MPが足りません' };
  }

  let guarding = false;
  const t = next.turn;
  const pSpd = fighter.spd * (t === 1 ? 1 + fighter.first_strike_bonus : 1);
  const pFirst = move.kind === 'guard' || pSpd >= rank.spd;

  const doPlayer = () => {
    if (next.p_hp <= 0 || next.f_hp <= 0) return;
    const pAtkMult = next.p_atk_buff > 0 ? 1.2 : 1;
    const fDefMult = next.f_debuff > 0 ? 0.8 : 1;

    if (move.kind === 'guard') {
      guarding = true;
      const mpGain = Math.max(2, Math.round(next.p_maxmp * 0.14));
      next.p_mp = Math.min(next.p_maxmp, next.p_mp + mpGain);
      const ev: ColosseumTurnEvent = {
        side: 'player',
        kind: 'guard',
        name: 'ぼうぎょ',
        amount: mpGain,
        text: `T${t}: ${fighter.name}は防御を固めた（被ダメージ半減・MP+${mpGain}）。`,
      };
      events.push(ev);
      next.logs.push(ev.text);
    } else if (move.kind === 'spell' && selectedSpell) {
      const sp = selectedSpell;
      next.p_mp -= sp.mp;
      if (sp.kind === 'heal') {
        const baseHeal = Math.round((sp.power + fighter.mag * 0.6) * fighter.heal_rate);
        const pctHeal = sp.self_heal_pct ? Math.round(next.p_maxhp * sp.self_heal_pct * fighter.heal_rate) : 0;
        const heal = baseHeal + pctHeal;
        next.p_hp = Math.min(next.p_maxhp, next.p_hp + heal);
        if (sp.self_buff === 'atk') next.p_atk_buff = Math.max(next.p_atk_buff, 3);
        if (sp.self_buff === 'def') next.p_def_buff = Math.max(next.p_def_buff, 3);
        const ev: ColosseumTurnEvent = {
          side: 'player',
          kind: 'heal',
          name: sp.name,
          amount: heal,
          text: `T${t}: ${fighter.name}の${sp.name}（HP+${heal}）`,
        };
        events.push(ev);
        next.logs.push(ev.text);
      } else {
        let dmg = sp.hybrid
          ? Math.max(
              5,
              Math.round(
                (sp.power + fighter.atk * (sp.atk_scale ?? 0.6) + fighter.mag * (sp.mag_scale ?? 0.6) - rank.def * (sp.def_scale ?? 0.35) * fDefMult) *
                  pAtkMult *
                  (0.9 + rng.next() * 0.2)
              )
            )
          : Math.max(
              5,
              Math.round(
                (sp.power + fighter.mag * (sp.mag_scale ?? 0.7) - rank.def * (sp.def_scale ?? 0.25) * fDefMult) *
                  pAtkMult *
                  (0.9 + rng.next() * 0.2)
              )
            );
        if (sp.pct_hp) {
          const rawPct = Math.max(1, Math.round(next.f_hp * sp.pct_hp));
          const cap = Math.max(1, Math.round(rank.hp * 0.2));
          dmg += Math.min(rawPct, cap);
        }
        next.f_hp = Math.max(0, next.f_hp - dmg);
        if (sp.self_heal_pct) {
          const sh = Math.round(next.p_maxhp * sp.self_heal_pct * fighter.heal_rate);
          next.p_hp = Math.min(next.p_maxhp, next.p_hp + sh);
        }
        if (sp.self_buff === 'def') next.p_def_buff = Math.max(next.p_def_buff, 3);
        if (sp.self_buff === 'atk') next.p_atk_buff = Math.max(next.p_atk_buff, 3);
        if (sp.debuff) next.f_debuff = Math.max(next.f_debuff, 3);
        const ev: ColosseumTurnEvent = {
          side: 'player',
          kind: 'spell',
          name: sp.name,
          amount: dmg,
          text: `T${t}: ${fighter.name}の${sp.name}！ ${dmg} ダメージ！`,
        };
        events.push(ev);
        next.logs.push(ev.text);
      }
    } else {
      const crit = rng.next() < 0.12;
      const base = Math.max(4, Math.round((fighter.atk * pAtkMult - rank.def * 0.4 * fDefMult) * (0.9 + rng.next() * 0.2)));
      const dmg = crit ? Math.round(base * 1.45) : base;
      next.f_hp = Math.max(0, next.f_hp - dmg);
      const ev: ColosseumTurnEvent = {
        side: 'player',
        kind: 'attack',
        name: 'こうげき',
        amount: dmg,
        text: `T${t}: ${fighter.name}の攻撃！ ${dmg} ダメージ${crit ? '（会心！）' : ''}。`,
      };
      events.push(ev);
      next.logs.push(ev.text);
    }
  };

  const doFoe = () => {
    if (next.p_hp <= 0 || next.f_hp <= 0) return;
    const fAtkMult = next.f_debuff > 0 ? 0.8 : 1;
    const pDefMult = (next.p_def_buff > 0 ? 0.8 : 1) * (guarding ? 0.5 : 1);
    const isMagic = rng.next() < 0.4;
    const raw = isMagic ? rank.mag * 0.95 - fighter.def * 0.3 : rank.atk - fighter.def * 0.45;
    const dmg = Math.max(4, Math.round(raw * fAtkMult * pDefMult * (0.9 + rng.next() * 0.2)));
    next.p_hp = Math.max(0, next.p_hp - dmg);
    const ev: ColosseumTurnEvent = {
      side: 'foe',
      kind: isMagic ? 'spell' : 'attack',
      name: isMagic ? '魔導撃' : '斬撃',
      amount: dmg,
      text: `T${t}: ${rank.champion_name}の${isMagic ? '魔導撃' : '斬撃'}！ ${dmg} ダメージ。`,
    };
    events.push(ev);
    next.logs.push(ev.text);
    if (next.p_hp === 0 && fighter.endure_once && !next.endure_used) {
      next.p_hp = 1;
      next.endure_used = true;
      const e2: ColosseumTurnEvent = {
        side: 'player',
        kind: 'endure',
        name: '土の不動',
        amount: 1,
        text: `T${t}: 土の不動で HP1 で踏みとどまった！`,
      };
      events.push(e2);
      next.logs.push(e2.text);
    }
  };

  if (pFirst) {
    doPlayer();
    doFoe();
  } else {
    doFoe();
    doPlayer();
  }

  if (next.p_atk_buff > 0) next.p_atk_buff--;
  if (next.p_def_buff > 0) next.p_def_buff--;
  if (next.f_debuff > 0) next.f_debuff--;

  let finished = false;
  let win = false;
  if (next.f_hp <= 0) {
    finished = true;
    win = true;
    next.logs.push(`勝利！ ${rank.champion_name}を打ち倒した！`);
  } else if (next.p_hp <= 0) {
    finished = true;
    win = false;
    next.logs.push(`敗北…… ${rank.champion_name}に惜しくも敗れた。`);
  } else {
    next.turn += 1;
  }

  next.last_events = events;
  next.logs = next.logs.slice(-14);
  next.seed = rng.state;
  return { battle: next, finished, win, events };
}
