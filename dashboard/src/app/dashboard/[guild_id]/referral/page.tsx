'use client';
import { useCallback, useEffect, useState } from 'react';
import { Gift, Handshake, Loader2, Plus, Save, Send, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import PageHeader from '@/components/PageHeader';
import ChannelSelect from '@/components/ChannelSelect';
import RoleSelect from '@/components/RoleSelect';
import InviterTable from './InviterTable';
import { summarizeInviters, DEFAULT_REFERRAL_SETTINGS, GENDER_LABELS, MAX_DAYS, MAX_MILESTONES, Milestone, ReferralMode, ReferralSettings, RewardMode, STATUS_LABELS } from '@/lib/referral';

interface Referral {
  invitee_id: string;
  inviter_id: string;
  status: string;
  gender: string | null;
  bonus_days: number;
  created_at: string;
}

const MODES: { value: ReferralMode; title: string; text: string }[] = [
  { value: 'approve', title: '本人が選んで、招待した人が承認', text: '招待された人が選ぶと、選ばれた人に確認が届きます。承認されてから入界すると成立します。' },
  { value: 'select', title: '本人が選ぶだけ', text: '招待された人が選ぶだけで登録されます。入界すると成立します。' },
];

const REWARD_MODES: { value: RewardMode; title: string; text: string }[] = [
  { value: 'per_person', title: '1人ごとに', text: '招待が1人成立するたびに、決めた額を出します。' },
  { value: 'milestone', title: '人数の達成で', text: '成立した人数が決めた人数に届いたときに出します（段階ごとに1回）。' },
];

const DAY_FIELDS: { key: 'male_days' | 'female_days' | 'other_days' | 'max_bonus_days'; label: string; hint: string }[] = [
  { key: 'male_days', label: '男性', hint: '1人あたり' },
  { key: 'female_days', label: '女性', hint: '1人あたり' },
  { key: 'other_days', label: 'その他', hint: '性別ロールが無い人' },
  { key: 'max_bonus_days', label: '上限', hint: '1人がのばせる合計' },
];

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/**
 * 招待と評価期間。招待された人が「招待してくれた人」を登録し、入界すると招待した人の評価期間が性別ごとの日数だけのびる。
 * メンバーは Bot のパネルから、自分の評価期間の残り日数（1日ごとに減る）と招待の状況を見られる。
 */
export default function ReferralPage({ params }: { params: { guild_id: string } }) {
  const guildId = params.guild_id;
  const api = `/api/guilds/${guildId}/referral`;
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [rewards, setRewards] = useState<Record<string, number>>({});
  const [roles, setRoles] = useState<{ id: string; name: string; color?: number }[]>([]);
  const [channels, setChannels] = useState<{ id: string; name: string; type: number }[]>([]);
  const [panelChannel, setPanelChannel] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'panel'>('');
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    const data = await fetch(api).then((r) => r.json());
    if (data.error) throw new Error(data.error);
    setSettings(data.settings);
    setReferrals(data.referrals ?? []);
    setNames(data.names ?? {});
    setRewards(data.rewards ?? {});
  }, [api]);

  useEffect(() => {
    Promise.all([
      load().catch((e) => toast.error(`設定の取得に失敗しました: ${e.message}`)),
      fetch(`/api/guilds/${guildId}/roles`).then((r) => r.json()).then((r) => Array.isArray(r) && setRoles(r.filter((x: any) => x.id !== guildId))).catch(() => {}),
      fetch(`/api/guilds/${guildId}/channels`).then((r) => r.json()).then((c) => Array.isArray(c) && setChannels(c)).catch(() => {}),
    ]).finally(() => setLoading(false));
  }, [guildId, load]);

  const set = <K extends keyof ReferralSettings>(key: K, value: ReferralSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const setMilestone = (i: number, patch: Partial<Milestone>) =>
    set('reward_milestones', settings.reward_milestones.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const addMilestone = () => {
    const last = settings.reward_milestones[settings.reward_milestones.length - 1];
    set('reward_milestones', [...settings.reward_milestones, { count: (Number(last?.count) || 0) + 1, amount: Number(last?.amount) || 100 }]);
  };
  const who = (id: string) => (names[id] ? `${names[id]}` : id);

  const save = async () => {
    setBusy('save');
    try {
      await send(api, 'POST', settings);
      toast.success('保存しました');
    } catch (e: any) {
      toast.error(`保存に失敗しました: ${e.message}`);
    } finally {
      setBusy('');
    }
  };

  const postPanel = async () => {
    setBusy('panel');
    try {
      await send(api, 'PUT', { channel_id: panelChannel });
      toast.success('数秒でパネルが設置されます');
    } catch (e: any) {
      toast.error(`設置に失敗しました: ${e.message}`);
    } finally {
      setBusy('');
    }
  };

  const remove = async (r: Referral) => {
    const extra = r.status === 'established' && r.bonus_days > 0 ? `\n${who(r.inviter_id)} さんの評価期間から ${r.bonus_days}日 を戻します。` : '';
    if (!window.confirm(`${who(r.invitee_id)} さんの招待（招待した人: ${who(r.inviter_id)}）を取り消しますか？${extra}`)) return;
    try {
      const data = await send(`${api}?invitee_id=${r.invitee_id}`, 'DELETE');
      toast.success(data.reverted_days ? `取り消して、評価期間を ${data.reverted_days}日 戻しました` : '取り消しました');
      await load();
    } catch (e: any) {
      toast.error(`取り消しに失敗しました: ${e.message}`);
    }
  };

  if (loading) return <div className="flex justify-center p-12"><Loader2 className="animate-spin text-zinc-500" /></div>;

  const shown = referrals.filter((r) => filter === 'all' || r.status === filter);
  const textChannels = channels.filter((c) => c.type === 0 || c.type === 5);
  const card = 'bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-4';

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader icon={Handshake} title="招待と評価期間" subtitle="招待が成立すると、招待した人の評価期間がのびます。メンバーはパネルから残り日数を見られます。" />

      <section className={card}>
        <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input type="checkbox" checked={settings.enabled} onChange={(e) => set('enabled', e.target.checked)} className="accent-red-600 w-4 h-4" />
          招待の登録を受け付ける
        </label>
        <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="登録のしかた">
          {MODES.map((m) => (
            <label key={m.value} className={`block rounded-lg border p-4 cursor-pointer ${settings.mode === m.value ? 'border-red-500 bg-red-500/10' : 'border-zinc-700'}`}>
              <span className="flex items-center gap-2 text-sm font-bold">
                <input type="radio" name="mode" checked={settings.mode === m.value} onChange={() => set('mode', m.value)} className="accent-red-600" />
                {m.title}
              </span>
              <span className="block text-xs text-zinc-400 mt-1">{m.text}</span>
            </label>
          ))}
        </div>
      </section>

      <section className={card}>
        <h2 className="font-bold">性別のロール</h2>
        <p className="text-xs text-zinc-500">招待された人が持っているロールで、のびる日数を決めます（両方あるときは女性）。</p>
        <div className="grid sm:grid-cols-2 gap-4">
          <RoleSelect label="男性のロール" roles={roles} multiple value={settings.male_role_ids} onChange={(v: string[]) => set('male_role_ids', v)} />
          <RoleSelect label="女性のロール" roles={roles} multiple value={settings.female_role_ids} onChange={(v: string[]) => set('female_role_ids', v)} />
        </div>
      </section>

      <section className={card}>
        <h2 className="font-bold">のびる日数</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {DAY_FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="block text-sm font-medium">{f.label}</span>
              <span className="block text-[11px] text-zinc-500 mb-1">{f.hint}</span>
              <div className="flex items-center gap-1">
                <input type="number" min={0} max={MAX_DAYS} aria-label={`${f.label}の日数`} value={settings[f.key]}
                  onChange={(e) => set(f.key, e.target.value === '' ? ('' as any) : Number(e.target.value))}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm" />
                <span className="text-sm text-zinc-400">日</span>
              </div>
            </label>
          ))}
        </div>
        <p className="text-xs text-zinc-500">
          評価期間の初期日数は「評価シート」の設定です。評価期間が終わった人や、評価期間の無い人は延びません（成立の記録だけ残ります）。
        </p>
      </section>

      <section className={card}>
        <h2 className="font-bold flex items-center gap-2"><Gift size={18} /> 招待の報酬（通貨）</h2>
        <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input type="checkbox" checked={settings.reward_enabled} onChange={(e) => set('reward_enabled', e.target.checked)} className="accent-red-600 w-4 h-4" />
          招待が成立したら、招待した人に通貨を出す
        </label>
        {settings.reward_enabled && (
          <>
            <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="報酬の出し方">
              {REWARD_MODES.map((m) => (
                <label key={m.value} className={`block rounded-lg border p-4 cursor-pointer ${settings.reward_mode === m.value ? 'border-amber-500 bg-amber-500/10' : 'border-zinc-700'}`}>
                  <span className="flex items-center gap-2 text-sm font-bold">
                    <input type="radio" name="reward_mode" checked={settings.reward_mode === m.value} onChange={() => set('reward_mode', m.value)} className="accent-amber-500" />
                    {m.title}
                  </span>
                  <span className="block text-xs text-zinc-400 mt-1">{m.text}</span>
                </label>
              ))}
            </div>
            {settings.reward_mode === 'per_person' ? (
              <label className="flex items-center gap-2 text-sm">
                1人成立ごとに
                <input type="number" min={0} aria-label="1人あたりの報酬" value={settings.reward_per_person}
                  onChange={(e) => set('reward_per_person', e.target.value === '' ? ('' as any) : Number(e.target.value))}
                  className="w-40 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm" />
                通貨
              </label>
            ) : (
              <div className="space-y-2">
                {settings.reward_milestones.map((m, i) => (
                  <div key={i} data-milestone={i} className="flex items-center gap-2 text-sm">
                    <input type="number" min={1} aria-label={`${i + 1}段目の人数`} value={m.count}
                      onChange={(e) => setMilestone(i, { count: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                      className="w-24 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2" />
                    人達成で
                    <input type="number" min={1} aria-label={`${i + 1}段目の報酬`} value={m.amount}
                      onChange={(e) => setMilestone(i, { amount: e.target.value === '' ? ('' as any) : Number(e.target.value) })}
                      className="w-40 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2" />
                    通貨
                    <button type="button" onClick={() => set('reward_milestones', settings.reward_milestones.filter((_, j) => j !== i))}
                      aria-label={`${i + 1}段目を消す`} className="text-zinc-500 hover:text-red-400 p-1"><Trash2 size={16} /></button>
                  </div>
                ))}
                {settings.reward_milestones.length < MAX_MILESTONES && (
                  <button type="button" onClick={addMilestone} className="text-sm text-amber-400 hover:text-amber-300 flex items-center gap-1">
                    <Plus size={14} /> 段階を追加
                  </button>
                )}
              </div>
            )}
            <p className="text-xs text-zinc-500">
              同じ報酬は2回出しません（取り消して登録し直しても同じ）。出した報酬は「ログ出力設定」の「招待報酬の付与」で選んだチャンネルに記録されます。
            </p>
          </>
        )}
        <div className="flex justify-end">
          <button onClick={save} disabled={busy !== ''} className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-bold flex items-center gap-2">
            {busy === 'save' ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} 設定を保存
          </button>
        </div>
      </section>

      <section className={card}>
        <h2 className="font-bold">パネルを設置</h2>
        <p className="text-xs text-zinc-500">登録・取り消し・届いた招待・自分の評価期間・ランキングのボタンが付いたパネルを出します。</p>
        <div className="flex gap-2 items-end">
          <div className="flex-1">
            <ChannelSelect label="設置するチャンネル" placeholder="チャンネルを選択..." channels={textChannels} value={panelChannel} onChange={(id: any) => setPanelChannel(id ? String(id) : '')} />
          </div>
          <button onClick={postPanel} disabled={!panelChannel || busy !== ''} className="px-4 py-2 rounded-lg bg-zinc-800 border border-zinc-700 disabled:opacity-50 text-sm flex items-center gap-2">
            {busy === 'panel' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} 設置
          </button>
        </div>
      </section>

      <section className={card}>
        <h2 className="font-bold">招待した人ごと</h2>
        <p className="text-xs text-zinc-500">誰が何人招待したか。行を押すと、その人が招待した人を表示します。</p>
        <InviterTable inviters={summarizeInviters(referrals, rewards)} who={who} />
      </section>

      <section className={card}>
        <div className="flex items-center justify-between">
          <h2 className="font-bold">招待の一覧</h2>
          <select aria-label="状態で絞り込む" value={filter} onChange={(e) => setFilter(e.target.value)} className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-sm">
            <option value="all">すべて（{referrals.length}）</option>
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}（{referrals.filter((r) => r.status === k).length}）</option>
            ))}
          </select>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-zinc-500">まだ招待はありません。</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-zinc-500">
              <tr><th className="py-1">招待された人</th><th>招待した人</th><th>状態</th><th>のびた日数</th><th className="sr-only">操作</th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.invitee_id} data-referral={r.invitee_id} className="border-t border-zinc-800">
                  <td className="py-2">{who(r.invitee_id)}</td>
                  <td>{who(r.inviter_id)}</td>
                  <td>{STATUS_LABELS[r.status] ?? r.status}{r.gender ? `（${GENDER_LABELS[r.gender] ?? r.gender}）` : ''}</td>
                  <td>{r.status === 'established' ? `+${r.bonus_days}日` : '-'}</td>
                  <td className="text-right">
                    <button onClick={() => remove(r)} aria-label="取り消す" className="text-zinc-500 hover:text-red-400 p-1"><Trash2 size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
