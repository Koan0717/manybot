/**
 * 統合版のスクリプトAPI（@minecraft/server・server-net・server-admin・server-ui）の、テスト用の作り物。
 * アドオンが呼んだもの（送信したHTTP・チャット・画面・テレポート・アイテムの出し入れ・ログ）を順に harness.trace に残す。
 * 画面の返事（どのボタンを押すか）と HTTP の返事はテストが harness に入れておく。
 */
export const harness = {
  trace: [],
  queue: [],
  intervals: [],
  subs: {},
  players: [],
  config: { variables: {}, secrets: {} },
  routes: {},
  answers: [],
  now: 1_700_000_000_000,
  commands: {},
};
const log = (...e) => harness.trace.push(e.length === 1 ? e[0] : e);

const subscriber = (name) => ({
  subscribe(cb) {
    harness.subs[name] = cb;
    return cb;
  },
});

// ---------------- @minecraft/server ----------------
export const system = {
  run(fn) {
    harness.queue.push(fn);
    return harness.queue.length;
  },
  runTimeout(fn, ticks) {
    log('runTimeout', ticks);
    harness.queue.push(fn);
  },
  runInterval(fn, ticks) {
    harness.intervals.push(fn);
    log('runInterval', ticks);
  },
  beforeEvents: { startup: subscriber('startup') },
  afterEvents: { scriptEventReceive: subscriber('scriptEventReceive') },
};

export const world = {
  afterEvents: { playerSpawn: subscriber('playerSpawn'), playerLeave: subscriber('playerLeave'), entityHurt: subscriber('entityHurt') },
  beforeEvents: { itemUse: subscriber('itemUse') },
  getAllPlayers: () => harness.players.filter((p) => p.isValid),
  getDimension: (id) => ({ id }),
};

const BLOCKS = new Set(['minecraft:dirt', 'minecraft:stone', 'minecraft:oak_log', 'minecraft:shulker_box']);
export const BlockTypes = { get: (id) => (BLOCKS.has(id) ? { id } : undefined) };

const MAX = { 'minecraft:diamond_sword': 1, 'minecraft:compass': 64, 'minecraft:ender_pearl': 16, 'minecraft:potion': 1, 'minecraft:shulker_box': 1 };
export class ItemStack {
  constructor(typeId, amount = 1) {
    this.typeId = typeId;
    this.amount = amount;
    this.nameTag = undefined;
    this.keepOnDeath = false;
    this._lore = [];
    this._enchants = [];
    this._damage = 0;
  }
  get maxAmount() {
    return MAX[this.typeId] ?? 64;
  }
  get localizationKey() {
    return `item.${this.typeId.replace(/^minecraft:/, '')}.name`;
  }
  getLore() {
    return [...this._lore];
  }
  setLore(lore) {
    this._lore = [...lore];
  }
  getComponent(name) {
    if (name === 'minecraft:enchantable') return { getEnchantments: () => this._enchants };
    if (name === 'minecraft:durability') return { damage: this._damage };
    return undefined;
  }
  clone() {
    const c = new ItemStack(this.typeId, this.amount);
    Object.assign(c, { nameTag: this.nameTag, keepOnDeath: this.keepOnDeath, _lore: [...this._lore], _enchants: [...this._enchants], _damage: this._damage });
    return c;
  }
  describe() {
    const d = `${this.typeId}×${this.amount}`;
    return this.nameTag || this._lore.length ? `${d}[${this.nameTag ?? ''}|${this._lore.join('/')}${this.keepOnDeath ? '|keep' : ''}]` : d;
  }
}

export const CommandPermissionLevel = { Any: 0, GameDirectors: 1, Admin: 2, Host: 3, Owner: 4 };
export const CustomCommandParamType = { String: 'String', Integer: 'Integer' };
export const CustomCommandStatus = { Success: 'Success', Failure: 'Failure' };

// ---------------- プレイヤー ----------------
export class Container {
  constructor(owner, size = 9) {
    this.owner = owner;
    this.size = size;
    this.slots = Array(size).fill(undefined);
  }
  getItem(i) {
    const it = this.slots[i];
    return it ? it.clone() : undefined;
  }
  setItem(i, item) {
    this.slots[i] = item ? item.clone() : undefined;
    log(`${this.owner}: slot${i} = ${item ? item.describe() : '空'}`);
  }
  addItem(item) {
    let left = item.amount;
    for (let i = 0; i < this.size && left > 0; i++) {
      const s = this.slots[i];
      if (s && s.typeId === item.typeId && !s.nameTag && !s._lore.length && !item.nameTag && !item._lore.length && s.amount < s.maxAmount) {
        const k = Math.min(left, s.maxAmount - s.amount);
        s.amount += k;
        left -= k;
      }
    }
    for (let i = 0; i < this.size && left > 0; i++) {
      if (!this.slots[i]) {
        const c = item.clone();
        c.amount = Math.min(left, item.maxAmount);
        this.slots[i] = c;
        left -= c.amount;
      }
    }
    log(`${this.owner}: 受け取り ${item.describe()}${left ? `（${left}個あふれた）` : ''}`);
    if (!left) return undefined;
    const rest = item.clone();
    rest.amount = left;
    return rest;
  }
  contents() {
    return this.slots.map((s, i) => (s ? `${i}:${s.describe()}` : null)).filter(Boolean);
  }
}

export class FakePlayer {
  constructor(name, { id = `id-${name}`, op = 'method', isOp = false, size = 9 } = {}) {
    this.name = name;
    this.id = id;
    this.typeId = 'minecraft:player';
    this.isValid = true;
    this.location = { x: 1, y: 2, z: 3 };
    this.selectedSlotIndex = 0;
    this.container = new Container(name, size);
    this.props = {};
    this._op = isOp;
    const self = this;
    this.dimension = { spawnItem: (item, loc) => log(`${self.name}: 足元に落とす ${item.describe()} @${JSON.stringify(loc)}`) };
    if (op === 'method') {
      this.isOp = () => this._op;
      this.setOp = (on) => {
        log(`${this.name}: setOp(${on})`);
        this._op = on;
      };
    } else if (op === 'level') {
      this._level = isOp ? CommandPermissionLevel.GameDirectors : CommandPermissionLevel.Any;
      Object.defineProperty(this, 'commandPermissionLevel', {
        get: () => this._level,
        set: (v) => {
          log(`${this.name}: commandPermissionLevel = ${v}`);
          this._level = v;
        },
      });
    } else if (op === 'broken') {
      this.isOp = () => this._op;
      this.setOp = () => {
        throw new Error('setOp は使えません');
      };
    }
  }
  sendMessage(msg) {
    log(`${this.name} へ: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
  }
  getComponent(name) {
    return name === 'minecraft:inventory' ? { container: this.container } : undefined;
  }
  teleport(loc, opts) {
    log(`${this.name}: teleport ${JSON.stringify(loc)} ${opts.dimension.id}`);
  }
  getDynamicProperty(k) {
    return this.props[k];
  }
  setDynamicProperty(k, v) {
    log(`${this.name}: ${k} = ${v}`);
    this.props[k] = v;
  }
}

// ---------------- @minecraft/server-net ----------------
export const HttpRequestMethod = { Get: 'Get', Post: 'Post' };
export class HttpHeader {
  constructor(key, value) {
    this.key = key;
    this.value = value;
  }
}
export class HttpRequest {
  constructor(uri) {
    this.uri = uri;
    this.body = '';
  }
  setMethod(m) {
    this.method = m;
  }
  setHeaders(h) {
    this.headers = h;
  }
  setTimeout(t) {
    this.timeout = t;
  }
  setBody(b) {
    this.body = b;
  }
}
export const http = {
  async request(req) {
    const path = req.uri.replace(/^https?:\/\/[^/]+/, '');
    const key = `${req.method} ${path.split('?')[0]}`;
    const headers = Object.fromEntries(req.headers.map((h) => [h.key, String(h.value)]));
    log('HTTP', req.method, req.uri, req.body ? JSON.parse(req.body) : null, headers, req.timeout);
    const route = harness.routes[`${req.method} ${path}`] ?? harness.routes[key];
    if (route === 'throw') throw new Error('connection refused');
    const r = typeof route === 'function' ? route(req.body ? JSON.parse(req.body) : undefined) : route;
    if (!r) return { status: 404, body: '{"error":"not found"}' };
    return { status: r.status ?? 200, body: r.raw ?? JSON.stringify(r.json ?? {}) };
  },
};

// ---------------- @minecraft/server-admin ----------------
export const secrets = { get: (k) => harness.config.secrets[k] };
export const variables = { get: (k) => harness.config.variables[k] };

// ---------------- @minecraft/server-ui ----------------
export const FormCancelationReason = { UserBusy: 'UserBusy', UserClosed: 'UserClosed' };

class Form {
  constructor(kind) {
    this.d = { kind, items: [] };
  }
  title(t) {
    this.d.title = t;
    return this;
  }
  body(b) {
    this.d.body = b;
    return this;
  }
  async show(player) {
    log('画面', player.name, this.d);
    let a = harness.answers.shift();
    // 関数なら、画面を出したときに呼んで返り値を返事にする（返事の前に持ち物を変えるなど）
    if (typeof a === 'function') a = a();
    if (a === undefined) return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
    log('返事', a);
    if (a === 'busy') return { canceled: true, cancelationReason: FormCancelationReason.UserBusy };
    if (a === 'close') return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
    if (Array.isArray(a)) return { canceled: false, formValues: a };
    return { canceled: false, selection: a };
  }
}
export class ActionFormData extends Form {
  constructor() {
    super('action');
  }
  button(text, icon) {
    this.d.items.push(icon ? [text, icon] : [text]);
    return this;
  }
}
export class MessageFormData extends Form {
  constructor() {
    super('message');
  }
  button1(t) {
    this.d.button1 = t;
    return this;
  }
  button2(t) {
    this.d.button2 = t;
    return this;
  }
}
export class ModalFormData extends Form {
  constructor() {
    super('modal');
  }
  textField(label, placeholder, opts) {
    this.d.items.push(['text', label, placeholder, opts]);
    return this;
  }
}
