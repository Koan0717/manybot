const API = 'https://discord.com/api/v10';

export class DiscordApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  bot?: boolean;
}

export interface DiscordGuildSummary {
  id: string;
  name: string;
  icon: string | null;
  owner_id?: string;
}

export interface DiscordGuildMember {
  user: DiscordUser;
  nick?: string | null;
  avatar?: string | null;
  roles: string[];
  joined_at?: string | null;
}

export interface DiscordRole {
  id: string;
  name: string;
  color: number;
  position: number;
  managed?: boolean;
  permissions?: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const MAX_RATE_LIMIT_RETRIES = 3;

async function parseRetryDelayMs(res: Response, attempt: number): Promise<number> {
  const header = res.headers.get('retry-after');
  const fromHeader = header !== null ? Number(header) : NaN;
  let sec = Number.isFinite(fromHeader) && fromHeader >= 0 ? fromHeader : NaN;
  if (!Number.isFinite(sec)) {
    const body = await res.json().catch(() => null);
    const fromBody = Number(body?.retry_after);
    if (Number.isFinite(fromBody) && fromBody >= 0) sec = fromBody;
  }
  if (!Number.isFinite(sec)) return 500 * (attempt + 1);
  return Math.min(3000, Math.max(100, Math.ceil(sec * 1000) + 50));
}

async function request<T>(path: string, authorization: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: { Authorization: authorization, ...(init.headers || {}) },
      cache: 'no-store',
    });
    if (res.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
      const waitMs = await parseRetryDelayMs(res, attempt);
      await sleep(waitMs);
      continue;
    }
    if (!res.ok) {
      throw new DiscordApiError(res.status, `Discord API error: ${res.status} ${path.split('?')[0]}`);
    }
    // ロール付与などは成功しても中身が無い（204）
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
  }
  throw new DiscordApiError(429, `Discord API error: 429 ${path.split('?')[0]}`);
}

function botAuthorization(): string {
  const token = process.env.DISCORD_BOT_TOKEN || process.env.BOT_TOKEN;
  if (!token) throw new DiscordApiError(500, 'DISCORD_BOT_TOKEN is not set');
  return `Bot ${token}`;
}

export const botRequest = <T>(path: string, init?: RequestInit) =>
  request<T>(path, botAuthorization(), init);

export const userRequest = <T>(path: string, accessToken: string) =>
  request<T>(path, `Bearer ${accessToken}`);

const MEMBER_CACHE_TTL_MS = 60_000;
const MEMBER_CACHE_MAX = 500;
const memberCache = new Map<string, { value: DiscordGuildMember; expiresAt: number }>();
const memberInFlight = new Map<string, Promise<DiscordGuildMember>>();

const DISCORD_CACHE_TTL_MS = 60_000;
const DISCORD_CACHE_MAX = 500;

function createTtlCache<T>(ttlMs = DISCORD_CACHE_TTL_MS, maxSize = DISCORD_CACHE_MAX) {
  const cache = new Map<string, { value: T; expiresAt: number }>();
  const inFlight = new Map<string, Promise<T>>();
  const prune = (now: number) => {
    cache.forEach((v, k) => {
      if (v.expiresAt <= now) cache.delete(k);
    });
    while (cache.size >= maxSize) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  };
  return {
    get(key: string, loader: () => Promise<T>): Promise<T> {
      const now = Date.now();
      const hit = cache.get(key);
      if (hit && hit.expiresAt > now) return Promise.resolve(hit.value);
      if (hit) cache.delete(key);

      const pending = inFlight.get(key);
      if (pending) return pending;

      const p = loader()
        .then((value) => {
          const ts = Date.now();
          prune(ts);
          cache.set(key, { value, expiresAt: ts + ttlMs });
          return value;
        })
        .finally(() => {
          inFlight.delete(key);
        });
      inFlight.set(key, p);
      return p;
    },
    clear() {
      cache.clear();
      inFlight.clear();
    },
  };
}

const guildSummaryCache = createTtlCache<DiscordGuildSummary>();
const guildRolesCache = createTtlCache<DiscordRole[]>();
const botGuildsCache = createTtlCache<DiscordGuildSummary[]>(DISCORD_CACHE_TTL_MS, 4);

function pruneMemberCache(now: number) {
  memberCache.forEach((v, k) => {
    if (v.expiresAt <= now) memberCache.delete(k);
  });
  while (memberCache.size >= MEMBER_CACHE_MAX) {
    const oldest = memberCache.keys().next().value;
    if (oldest === undefined) break;
    memberCache.delete(oldest);
  }
}

/**
 * サーバーメンバー取得を短期TTLキャッシュ＋同時呼び出しの統合（in-flight共有）付きで行う。
 * アクティビティ起動直後に複数APIが同時にDiscordへ飛んで429になるのを防ぐ。
 */
export async function fetchGuildMemberCached(guildId: string, userId: string): Promise<DiscordGuildMember> {
  const key = `${guildId}:${userId}`;
  const now = Date.now();
  const hit = memberCache.get(key);
  if (hit && hit.expiresAt > now) return hit.value;
  if (hit) memberCache.delete(key);

  const pending = memberInFlight.get(key);
  if (pending) return pending;

  const p = botRequest<DiscordGuildMember>(`/guilds/${guildId}/members/${userId}`)
    .then((member) => {
      const ts = Date.now();
      pruneMemberCache(ts);
      memberCache.set(key, { value: member, expiresAt: ts + MEMBER_CACHE_TTL_MS });
      return member;
    })
    .finally(() => {
      memberInFlight.delete(key);
    });
  memberInFlight.set(key, p);
  return p;
}

export function fetchGuildSummaryCached(guildId: string): Promise<DiscordGuildSummary> {
  return guildSummaryCache.get(guildId, () => botRequest<DiscordGuildSummary>(`/guilds/${guildId}`));
}

export function fetchGuildRolesCached(guildId: string): Promise<DiscordRole[]> {
  return guildRolesCache.get(guildId, () => botRequest<DiscordRole[]>(`/guilds/${guildId}/roles`));
}

export function listBotGuildsCached(): Promise<DiscordGuildSummary[]> {
  return botGuildsCache.get('bot', () => listBotGuilds());
}

export function clearGuildMemberCache() {
  memberCache.clear();
  memberInFlight.clear();
}

export function clearDiscordCaches() {
  clearGuildMemberCache();
  guildSummaryCache.clear();
  guildRolesCache.clear();
  botGuildsCache.clear();
}

/** /users/@me/guilds は最大200件ずつなので、after で続きを辿る */
export async function listAllGuilds(authorization: string): Promise<DiscordGuildSummary[]> {
  const all: DiscordGuildSummary[] = [];
  let after: string | undefined;
  for (let page = 0; page < 10; page++) {
    const query = `?limit=200${after ? `&after=${after}` : ''}`;
    const batch = await request<DiscordGuildSummary[]>(`/users/@me/guilds${query}`, authorization);
    all.push(...batch.map((g) => ({ id: g.id, name: g.name, icon: g.icon ?? null })));
    if (batch.length < 200) break;
    after = batch[batch.length - 1].id;
  }
  return all;
}

/** サーバーの全メンバー（Botを含む）。1回 1000 人ずつ取る */
export async function fetchAllGuildMembers(guildId: string): Promise<DiscordGuildMember[]> {
  const all: DiscordGuildMember[] = [];
  let after = '0';
  for (let i = 0; i < 100; i++) {
    const page = await botRequest<DiscordGuildMember[]>(`/guilds/${guildId}/members?limit=1000&after=${after}`);
    all.push(...page);
    if (page.length < 1000) break;
    after = page[page.length - 1].user.id;
  }
  return all;
}

export const listBotGuilds = () => listAllGuilds(botAuthorization());
export const listUserGuilds = (accessToken: string) => listAllGuilds(`Bearer ${accessToken}`);

let cachedClientId: string | null = null;

/**
 * DiscordアプリケーションのクライアントID。
 * 環境変数があればそれを使い、無ければ DISCORD_BOT_TOKEN から Discord API で取得する
 * （/api/system/status と同じ方式。NEXT_PUBLIC_ の値はビルド時に埋め込まれるため、実行時に取れる形にしてある）。
 */
export async function getClientId(): Promise<string> {
  const fromEnv = (process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID || process.env.DISCORD_CLIENT_ID)?.trim();
  if (fromEnv) return fromEnv;
  if (cachedClientId) return cachedClientId;
  const app = await botRequest<{ id: string }>('/oauth2/applications/@me');
  cachedClientId = app.id;
  return app.id;
}

/** ブラウザ（Activity外）からのDiscordログインで、Discordから戻ってくるページ */
export const WEB_OAUTH_CALLBACK_PATH = '/login/discord-callback';

/**
 * 認可コードをアクセストークンに交換する。
 * redirectUri は、ブラウザでの通常のOAuth2（認可時に redirect_uri を指定したもの）のときだけ渡す。
 * Activity の SDK で得たコードは redirect_uri なしで交換する。
 */
export async function exchangeCodeForToken(code: string, redirectUri?: string): Promise<string> {
  // 貼り付け時に紛れ込みやすい前後の空白・改行を除く（残っていると invalid_client になる）
  const clientSecret = process.env.DISCORD_CLIENT_SECRET?.trim();
  if (!clientSecret) {
    throw new DiscordApiError(500, 'DISCORD_CLIENT_SECRET が未設定です');
  }
  let clientId: string;
  try {
    clientId = await getClientId();
  } catch {
    throw new DiscordApiError(500, 'DiscordのクライアントIDを取得できませんでした（DISCORD_BOT_TOKEN を確認してください）');
  }

  const res = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    }),
    cache: 'no-store',
  });
  if (!res.ok) {
    // 原因の切り分け用に、Discordが返したエラー名（invalid_grant / invalid_client など）を残す。秘密情報は含まれない
    const body = await res.json().catch(() => null);
    const reason = [body?.error, body?.error_description].filter(Boolean).join(': ');
    throw new DiscordApiError(401, `トークン交換に失敗 (${res.status}${reason ? ` ${reason}` : ''})`);
  }
  const data = await res.json();
  if (typeof data.access_token !== 'string') {
    throw new DiscordApiError(401, 'Discord token exchange returned no access_token');
  }
  return data.access_token;
}

export function userAvatarUrl(user: DiscordUser): string {
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`;
  }
  const index = Number((BigInt(user.id) >> BigInt(22)) % BigInt(6));
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export function memberAvatarUrl(guildId: string, member: DiscordGuildMember): string {
  if (member.avatar) {
    return `https://cdn.discordapp.com/guilds/${guildId}/users/${member.user.id}/avatars/${member.avatar}.png?size=128`;
  }
  return userAvatarUrl(member.user);
}

export function memberDisplayName(member: DiscordGuildMember): string {
  return member.nick || member.user.global_name || member.user.username;
}
