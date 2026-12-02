// アドオン全体で使うもの: 設定（BDS の variables.json・secrets.json）、ダッシュボードへの HTTP、
// ダッシュボードから受け取った設定（remote）、チャットへの送信
import { system, world } from '@minecraft/server';
import { http, HttpRequest, HttpHeader, HttpRequestMethod } from '@minecraft/server-net';
import { secrets, variables } from '@minecraft/server-admin';

export const ADDON_VERSION = '1.3.2';
export const SCRIPT_API_VERSION = '2.0.0';
export const HEARTBEAT_TICKS = 20 * 60;
export const PREFIX = '§a[ManyBot]§r ';

// ------------------------------------------------------------
// 設定
// ------------------------------------------------------------
export let baseUrl = '';
export let serverName = null;
export let apiKey = null; // SecretString（secrets.json）か文字列（variables.json）
export let usesSecret = false;

export function loadConfig() {
  baseUrl = String(variables.get('manybot_url') ?? '').replace(/\/+$/, '');
  serverName = variables.get('manybot_server_name') ?? null;
  apiKey = secrets.get('manybot_api_key') ?? null;
  usesSecret = !!apiKey;
  // secrets.json を使わない場合の予備（キーがログ等に出やすいので推奨しない）
  if (!apiKey) apiKey = variables.get('manybot_api_key') ?? null;
  if (!baseUrl || !apiKey) {
    console.warn('[ManyBot] manybot_url / manybot_api_key が未設定です。config/default/variables.json と secrets.json を確認してください。');
  }
}

// ダッシュボードから受け取った設定（ハートビートの返り値）
export let remote = { currency_name: 'コイン', features: { pay: true, sell: true, market: true }, sell_prices: [], lobby: null, operators: null };

/** ダッシュボードの設定を置き換える（ハートビートの返り値を受け取ったとき） */
export function setRemote(next) {
  remote = next;
}

// ------------------------------------------------------------
// HTTP
// ------------------------------------------------------------
export async function api(method, path, body) {
  if (!baseUrl || !apiKey) return { ok: false, error: 'アドオンの設定（URL・APIキー）がされていません' };
  const req = new HttpRequest(`${baseUrl}${path}`);
  req.setMethod(method === 'GET' ? HttpRequestMethod.Get : HttpRequestMethod.Post);
  req.setHeaders([new HttpHeader('Content-Type', 'application/json'), new HttpHeader('X-ManyBot-Key', apiKey)]);
  req.setTimeout(10);
  if (body !== undefined) req.setBody(JSON.stringify(body));
  try {
    const res = await http.request(req);
    let data = {};
    try {
      data = JSON.parse(res.body || '{}');
    } catch {
      data = {};
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, status: res.status, error: data.error || `HTTP ${res.status}` };
    }
    return { ok: true, ...data };
  } catch (e) {
    return { ok: false, error: `ダッシュボードに接続できませんでした (${e})` };
  }
}

export function onlineNames(exclude) {
  return world
    .getAllPlayers()
    .map((p) => p.name)
    .filter((n) => n !== exclude);
}

export const fmt = (n) => Number(n ?? 0).toLocaleString();
export const say = (player, msg) => system.run(() => player.isValid && player.sendMessage(PREFIX + msg));
export const later = (fn) => system.run(fn);
