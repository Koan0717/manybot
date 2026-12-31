import type { Game } from './engine';
import { RPG_FRIENDS, type RpgFriend } from '../shared';
import { BOND_NAMES, FRIENDS, ITEMS } from './data';
import { sparringGroups } from './maps';

/**
 * ストーリー（会話・出来事）。NPC の id ごとに、話しかけたときの流れを書く。
 *
 * 章（save.chapter）
 *   0: 入学試験 … 正門前の試験官 → 試験の迷宮の「試練のゴーレム」
 *   1: 学院生活 … 中庭・図書館・寮・購買・訓練場。セイラ先輩の課外活動で「星詠みの森」へ
 *   2: 学院祭   … 学院長の挨拶のあと時計塔の封印が解け、「虚無の魔導士ノクス」と対決
 *   3: エピローグ … 自由に過ごせる。仲間との絆を最大まで深められる
 */

const hm = (g: Game) => g.settings.headmaster_name;

export async function runOpening(g: Game) {
  await g.wait(400);
  await g.say(['（ここが……エリシア魔法学院。）', '（選ばれし者だけが集うという、秘密の学院——。）']);
  await g.say('【操作方法】\n移動: 十字キー / WASD（画面のボタンでも可）\n話す・調べる: A（Z・Enter・Space）\nメニュー・もどる: B（X・Esc）');
  await g.say('（門の前に、試験官らしき人が立っている。話しかけてみよう。）');
}

// ───────────────────────── 仲間（絆） ─────────────────────────

const FRIEND_TALK: Record<RpgFriend, { up: Record<number, string[]>; idle: Record<number, string[]> }> = {
  rio: {
    up: {
      1: [
        'おっ、新入生か？ 俺はリオ！ 炎の魔法なら誰にも負けねえ！',
        '入学試験、ゴーレムを倒したんだって？ やるじゃん！',
        'なあ、これから一緒に強くなろうぜ。ライバル兼……友達ってやつだ！',
      ],
      2: [
        '学院祭、最高だな！ ……って、なんだよあの鐘の音。',
        '時計塔に行くんだろ？ 止めたって行くよな、お前は。',
        '俺の炎、必要なときはいつでも呼べよ。……お前は、俺の親友だからな！',
      ],
      3: [
        'お前と出会ってから、俺、ちょっと変わった気がするんだ。',
        '一人で突っ走るより、誰かと一緒の方が強くなれるって、わかったからさ。',
        'これからもよろしくな、相棒！',
      ],
    },
    idle: {
      1: ['訓練場の教官、怖いけどめちゃくちゃ強いんだぜ。模擬戦で鍛えてもらおうぜ！'],
      2: ['時計塔の封印……絶対に何とかしような！'],
      3: ['次の学院祭は、俺たちで出し物やろうぜ！'],
    },
  },
  mina: {
    up: {
      1: [
        'あ……こんにちは。わたし、ミナっていいます。水と癒しの魔法を勉強しています。',
        'この図書館、落ち着くんです。いろんな人の知識が、ここに集まってるから。',
        'もしよかったら……お友達になってくれますか？ 困ったときは、わたしが癒しますね。',
      ],
      2: [
        '学院祭の飾り、きれいですね……。でも、さっきの鐘の音、胸がざわざわします。',
        'あなたが行くなら、わたしも力になりたい。怖いけど……あなたと一緒なら。',
        'わたしたち、もう親友……ですよね？',
      ],
      3: [
        '入学したころ、わたし、誰とも話せなかったんです。',
        'でもあなたが話しかけてくれて、世界が少しずつ広がっていきました。',
        'ありがとう。これからも、たくさんの思い出を一緒に作りましょうね。',
      ],
    },
    idle: {
      1: ['司書さんに話しかけると、珍しい魔法を教えてくれるかもしれませんよ。'],
      2: ['無理はしないでくださいね。いつでも癒しますから。'],
      3: ['次はどんな本を読もうかな……。おすすめ、ありますか？'],
    },
  },
  seira: {
    up: {
      1: [
        'あら、あなたが噂の新入生ね。わたしはセイラ。星詠み専攻の二年よ。',
        'ちょうど課外活動の相棒を探していたの。西の「星詠みの森」で、星の欠片が騒いでいるのよ。',
        '森の奥には、星の欠片を守る守護獣がいるわ。準備をして、森へ向かってちょうだい。',
        '……それと、困ったら頼ってね。先輩として、あなたを導いてあげる。',
      ],
      2: [
        '星の欠片が、強く震えている……。時計塔の封印が、もうもたないわ。',
        'あの塔には、昔この学院を追われた魔導士が封じられているの。',
        'あなたなら大丈夫。星詠みのわたしが言うんだから、間違いないわ。……信じてる。',
      ],
      3: [
        '星はね、一つだけでは星座にならないの。',
        'あなたと、リオくんと、ミナちゃんと……みんなが繋がって、ひとつの物語になる。',
        'これからも一緒に、この学院の歴史を紡いでいきましょう。',
      ],
    },
    idle: {
      1: ['森の守護獣は手強いわ。購買で装備を整えてから行くといいわよ。'],
      2: ['時計塔は中庭の北東よ。気をつけてね。'],
      3: ['今夜も星がきれいね。あなたの星も、よく見えるわ。'],
    },
  },
};

async function friendTalk(g: Game, f: RpgFriend) {
  const d = FRIENDS[f];
  const fname = g.friendName(f);
  const cap = Math.min(3, g.save.chapter);
  const t = FRIEND_TALK[f];
  if (cap <= 0) {
    await g.say('……（今は話しかけられないようだ）');
    return;
  }
  const cur = g.save.bonds[f];
  if (cur < cap) {
    const next = cur + 1;
    await g.say(t.up[next], fname);
    g.raiseBond(f, next);
    g.sfx('level');
    await g.say(
      next === 1
        ? `${fname}と知り合った！（絆Lv1 ${BOND_NAMES[1]}）\n戦闘の「きずな」で ${fname}の「${d.skill}」が使えるようになった！`
        : `${fname}との絆が深まった！（絆Lv${next} ${BOND_NAMES[next]}）\n「${d.skill}」の力が強くなった！`
    );
    if (f === 'seira' && next === 1) g.setFlag('forest_briefed');
    if (RPG_FRIENDS.every((x) => g.save.bonds[x] >= 3)) {
      await g.say(
        `${RPG_FRIENDS.map((x) => g.friendName(x)).join('、')}——3人すべてと「無二の絆」で結ばれた！\nあなたは、この学院にかけがえのない居場所を見つけた。`
      );
      await g.saveGame();
      await g.milestone('bonds_max');
    }
    return;
  }
  await g.say(t.idle[cap] ?? t.idle[1], fname);
}

// ───────────────────────── NPC ─────────────────────────

const NPCS: Record<string, (g: Game) => Promise<void>> = {
  async examiner(g) {
    const name = g.npcName('examiner', '試験官グラウス');
    if (g.save.chapter >= 1) {
      await g.say(
        ['おお、君か。学院での活躍は聞いているよ。', '試験の迷宮は、今も修行の場として開いている。腕試しに使うといい。', '……少し休んでいきなさい。'],
        name
      );
      g.fullHeal();
      g.sfx('heal');
      await g.say('（HPとMPが全回復した）');
      return;
    }
    if (g.hasFlag('exam_cleared')) {
      await g.say(
        ['その輝き……試練の核が、君の魔力に応えたのだな。', '見事だ。入学試験は、これにて合格とする！', `${g.name}、エリシア魔法学院への入学を許可する。`],
        name
      );
      g.save.chapter = 1;
      g.setFlag('exam_pass');
      g.sfx('win');
      await g.say('🎉 入学試験に合格した！');
      await g.saveGame();
      await g.milestone('exam_pass');
      await g.say('さあ、門は開かれた。大講堂で入学式が始まる。急ぎなさい。', name);
      await entranceCeremony(g);
      return;
    }
    if (!g.hasFlag('exam_briefed')) {
      await g.say(
        [
          'ようこそ、エリシア魔法学院へ。私は入学試験の試験官、グラウスだ。',
          '試験の内容は簡単だ。西にある洞窟「試験の迷宮」の最奥へ進み、試練の核を守るゴーレムを鎮めること。',
          '迷宮には魔物も棲んでいる。魔法とアイテムを上手に使いなさい。',
          '疲れたら、いつでも私に話しかけるといい。回復してあげよう。',
        ],
        name
      );
      g.setFlag('exam_briefed');
      await g.say('（西の洞窟「試験の迷宮」に入れるようになった！）');
      return;
    }
    await g.say(['試練の核は、迷宮の最も奥だ。焦らずに進みなさい。', 'さあ、少し休むといい。'], name);
    g.fullHeal();
    g.sfx('heal');
    await g.say('（HPとMPが全回復した）');
  },

  async applicant(g) {
    await g.say(['き、緊張するね……。', 'ここに入学できたら、たくさん友達を作りたいんだ。', 'お互い、合格しようね！'], g.npcName('applicant', '受験生'));
  },

  async gate_guard(g) {
    await g.say(['合格おめでとう！ 門の向こうが学院の中庭だよ。', '学院の中には、大講堂・図書館・寮・購買・訓練場があるんだ。'], '在校生');
  },

  async golem(g) {
    await g.say(['迷宮の最奥に、石の巨人がうずくまっている。', '胸には青く輝く「試練の核」——。', '石の巨人が、ゆっくりと目を覚ました！']);
    const r = await g.fight(['golem'], { boss: true });
    if (r !== 'win') return;
    g.setFlag('exam_cleared');
    await g.say(['ゴーレムは静かに崩れ、試練の核があなたの魔力に応えて輝いた。', '（試験官のもとへ戻って報告しよう）']);
    await g.saveGame();
  },

  async headmaster(g) {
    const name = `学院長 ${hm(g)}`;
    if (g.save.chapter === 1) {
      await g.say(
        [
          `${g.name}くん、学院生活には慣れたかね？`,
          'この学院には、図書館・寮・購買・訓練場……さまざまな施設がある。存分に使うといい。',
          '西の「星詠みの森」では、セイラくんが課外活動の仲間を探していたようじゃ。',
        ],
        name
      );
      return;
    }
    if (g.save.chapter === 2) {
      if (!g.hasFlag('tower_open')) {
        await g.say(
          [
            'ようこそ、学院祭へ！ 今年も多くの仲間が集い、この日を迎えられたことを嬉しく思う。',
            '学院祭とは、学院の歴史を皆で紡ぐ日じゃ。出会い、語らい、笑い合う——それこそがELYSIAの魔法なのじゃよ。',
          ],
          name
        );
        g.sfx('damage');
        await g.wait(300);
        await g.say(['——ゴォォン……ゴォォン……', '時計塔の鐘が、不気味な音を響かせた！']);
        await g.say(
          [
            'この音は……！ 時計塔の封印が、解けかけておる！',
            'かつてこの学院を追われた魔導士ノクス——人と人との繋がりを否定し、すべてを虚無に還そうとした男じゃ。',
            `${g.name}くん、星の欠片を持つ君なら、塔の扉を開けられる。どうか、学院を守ってくれ！`,
          ],
          name
        );
        g.setFlag('tower_open');
        await g.say('（中庭の北東にある時計塔に入れるようになった！）');
        await g.say('（仲間たちにも、声をかけていこう）');
        await g.saveGame();
        return;
      }
      await g.say(['時計塔は中庭の北東じゃ。', '一人で背負うことはない。仲間の力を借りるのじゃよ。'], name);
      return;
    }
    if (g.save.chapter >= 3) {
      await g.say(
        [
          `${g.name}くん、学院を救ってくれて、本当にありがとう。`,
          'じゃが、君の物語はまだ始まったばかりじゃ。',
          'これからも仲間と出会い、絆を深め、この学院の歴史を共に紡いでいっておくれ。',
        ],
        name
      );
      return;
    }
    await g.say('……。', name);
  },

  async rio(g) {
    await friendTalk(g, 'rio');
  },
  async mina(g) {
    await friendTalk(g, 'mina');
  },
  async seira(g) {
    await friendTalk(g, 'seira');
    if (g.save.chapter >= 1 && !g.hasFlag('forest_briefed') && g.save.bonds.seira >= 1) g.setFlag('forest_briefed');
  },

  async librarian(g) {
    const name = g.npcName('librarian', '司書ヘルミナ');
    if (!g.save.extra_spells.includes('lumina')) {
      await g.say(
        [
          'ようこそ、大図書館へ。ここには、学院が千年かけて集めた知識が眠っています。',
          'あなたは新入生ですね。……ふふ、熱心な目をしている。',
          'この魔導書をお読みなさい。星の光を矢に変える、古い魔法が記されています。',
        ],
        name
      );
      g.learnSpell('lumina');
      g.sfx('level');
      await g.say('新しい魔法「ルミナスアロー」を覚えた！');
      return;
    }
    await g.say(['知識は、誰かと分かち合ってこそ輝くもの。', 'わからないことがあれば、いつでも尋ねにいらっしゃい。'], name);
  },

  async roommate(g) {
    await g.say(
      [
        `よう、${g.name}！ 同じ寮の仲間同士、よろしくな。`,
        '奥のベッドで休めば、HPもMPも元通り。冒険の記録もつけられるぞ。',
        'あと、そこの宝箱は入寮祝いだってさ。開けてみな！',
      ],
      g.npcName('roommate', 'ルームメイトのカイ')
    );
  },

  async shopkeeper(g) {
    await g.shop();
  },

  async market_guide(g) {
    await g.say(
      [
        'メンバー同士で品物を売り買いする「市場」があるんだ。',
        '値段を入力して出品するから、ゲームの中じゃなくて\nメンバーページの「RPG」タブの「市場」から使ってね。',
        '売れたら手数料を引いた代金が届くよ。',
      ],
      g.npcName('market_guide', '市場の案内係')
    );
  },

  async arena_clerk(g) {
    await g.arena();
  },

  async instructor(g) {
    const name = g.npcName('instructor', '教官ドルガン');
    const c = await g.choose('ここは魔法訓練場だ。どうする？', ['模擬戦をする', 'かかしで練習', '戦いの心得を聞く', 'やめる'], true);
    if (c === 0) {
      await g.say('いいだろう、かかってこい！ 召喚獣を呼び出す！', name);
      const groups = sparringGroups(g.save);
      const group = groups[Math.floor(Math.random() * groups.length)];
      const r = await g.fight(group, { sparring: true, noEscape: false });
      if (r === 'win') await g.say('悪くない。だが慢心するなよ。', name);
    } else if (c === 1) {
      await g.say('かかしで技を試してみろ。経験は得られんが、使い心地は分かるはずだ。', name);
      await g.fight(['dummy']);
    } else if (c === 2) {
      await g.say(
        [
          '【たたかう】杖で殴る。MPを使わない。',
          '【まほう】MPを使う。全体攻撃や回復もある。属性ごとに覚える魔法が違うぞ。',
          '【きずな】仲間の力を借りる。戦闘ごとに一人一回。絆が深いほど強い！',
          '危なくなったらポーションか回復魔法だ。寮のベッドや、中庭の泉でも回復できる。',
        ],
        name
      );
    }
  },

  async student1(g) {
    const lines =
      g.save.chapter >= 2
        ? ['学院祭、楽しいね！ 屋台の星型クッキー、もう食べた？']
        : ['この学院では、授業だけじゃなくて交流もすっごく大事なんだって。', 'いろんな人に話しかけてみるといいよ！'];
    await g.say(lines, '生徒');
  },
  async student2(g) {
    await g.say(
      g.save.chapter >= 3
        ? ['時計塔の鐘、前よりきれいな音になった気がする。', '……君のおかげなのかな？']
        : ['中庭の泉の水を飲むと、魔力が満ちるって噂だよ。', '実際、疲れたときに飲むと元気が出るんだ。'],
      '生徒'
    );
  },
  async student3(g) {
    await g.say(
      ['知識を求める人も、交流を求める人も、ここでは誰でも歓迎なんだ。', 'ELYSIAは、すべての可能性を受け入れる場所……って、入学案内に書いてあったよ。'],
      '生徒'
    );
  },
  async student4(g) {
    await g.say(['購買の装備、高いけど性能はバツグンなんだ。', '魔物を倒してゴールドを貯めよう！'], '生徒');
  },
  async student5(g) {
    await g.say(['大講堂では、入学式や学院祭の式典が開かれるんだ。', '学院長先生のお話、長いけどいいこと言うんだよね。'], '生徒');
  },
  async student6(g) {
    await g.say(['学院長先生は、学院の誰よりも強い魔法使いなんだって。', 'でも、いつも「繋がりこそが一番の魔法じゃ」って言うの。'], '生徒');
  },
  async student7(g) {
    await g.say(['静かにね。ここは図書館だよ……。', '奥の本棚に、学院の歴史の本があるよ。'], '生徒');
  },
  async student8(g) {
    await g.say(['エーテルはMPを回復できるんだ。魔法使いには必需品だね。'], '生徒');
  },

  async vendor(g) {
    const name = g.npcName('vendor', '屋台の先輩');
    if (!g.hasFlag('festival_gift')) {
      await g.say(['いらっしゃい！ 学院祭の記念に、これをどうぞ！'], name);
      g.setFlag('festival_gift');
      g.addItem('hipotion', 2);
      g.addItem('ether', 2);
      g.sfx('chest');
      await g.say(`${ITEMS.hipotion.name}×2と ${ITEMS.ether.name}×2をもらった！`);
      return;
    }
    await g.say(['楽しんでいってね！'], name);
  },
  async vendor2(g) {
    await g.say(['星型クッキーはいかが？ ……お代はいらないよ、今日はお祭りだからね！'], g.npcName('vendor2', '屋台の先輩'));
    g.fullHeal();
    g.sfx('heal');
    await g.say('甘くて、ほんのり魔力の味がする。（HPとMPが全回復した）');
  },
  async musician(g) {
    g.sfx('level');
    await g.say(
      g.save.chapter >= 3
        ? ['♪ 星の鐘が 鳴り響く 夜に～', 'あなたと仲間の物語を、歌にしてもいいかしら？']
        : ['♪ 出会いの数だけ 魔法がある～', 'ふふ、学院祭の歌よ。あなたも一緒に歌わない？'],
      '吟遊詩人'
    );
  },

  async guardian(g) {
    await g.say(['森の最奥、星明かりの広場——。', '星の欠片を背に、巨大な獣がこちらを見据えている。', '森の守護獣ヴェルダが、低くうなり声をあげた！']);
    const r = await g.fight(['guardian'], { boss: true });
    if (r !== 'win') return;
    g.setFlag('forest_clear');
    g.save.chapter = 2;
    await g.say(['ヴェルダは穏やかな目に戻り、静かに森の奥へと帰っていった。', '足元で、星の欠片がきらきらと輝いている。', '星の欠片を手に入れた！']);
    await g.saveGame();
    await g.milestone('forest_clear');
    await g.say(['学院の方から、にぎやかな音楽が聞こえてくる……。', '学院祭が始まったようだ！ 学院に戻って、大講堂の学院長に会いに行こう。']);
  },

  async nox(g) {
    const name = '虚無の魔導士ノクス';
    await g.say(
      [
        '……来たか、学院の子よ。',
        '繋がり？ 絆？ くだらぬ。人は結局、独りで生まれ、独りで消えていく。',
        'ならば最初から、すべて虚無に還してしまえばよい。この学院ごとな！',
      ],
      name
    );
    await g.say(['（リオ、ミナ、セイラ先輩の声が、心の中に響く——）', '「一人じゃないよ」']);
    const r = await g.fight(['nox'], { boss: true });
    if (r !== 'win') return;
    await g.say(['……なぜだ。なぜ、独りでない者は、これほどまでに強い……。', '……そうか。私にも、かつては……。'], name);
    await g.say('ノクスの姿は光の粒となり、夜空へと溶けていった……。');
    g.setFlag('tower_clear');
    g.save.chapter = 3;
    g.fullHeal();
    await g.saveGame();
    await g.milestone('tower_clear');
    await g.warp('hall', 9, 5, 3);
    await g.say(
      [
        `${g.name}くん……よくぞ、学院を守ってくれた。`,
        'ノクスもまた、かつては繋がりを求めた者じゃった。君の絆が、彼の心を救ったのじゃろう。',
        '今日この日のことは、学院の歴史に刻まれる。君と、君の仲間たちの物語としてな。',
      ],
      `学院長 ${hm(g)}`
    );
    await g.playEnding([
      `${g.settings.title} — ${g.settings.subtitle}`,
      '',
      '時計塔の鐘は、再び澄んだ音色を響かせた。',
      '学院祭の夜空には、星の欠片がきらめいている。',
      '',
      `入学試験に挑んだあの日から、${g.name}は多くの人と出会い、絆を結んだ。`,
      '',
      'リオ ― 炎の新入生',
      'ミナ ― 癒し手の新入生',
      'セイラ ― 星詠みの先輩',
      `学院長 ${hm(g)}`,
      'そして、この学院に集うすべての仲間たち。',
      '',
      '知識を求める者も、交流を求める者も。',
      '己の才能を磨く者も、まだ見ぬ自分を探す者も。',
      'ELYSIAは、すべての可能性を受け入れる場所。',
    ]);
    await g.say(['【エピローグ】', 'その後も学院生活は続いていく。', '仲間たちと話して、絆をさらに深めよう。訓練場で腕を磨くのもいいだろう。']);
    await g.saveGame();
  },
  town_guide: async (g) => {
    await g.say(
      [
        'ようこそ、門前町エリシアへ！',
        '北西が「旅人の宿」、北東が「町の道具屋」。',
        '南西が「冒険者ギルド（レイド・コロシアム）」、南東が「精錬所（伝説武具）」だよ！',
        '町の東には「蒼霧の森」、南には「古の迷宮（無限迷宮）」が広がっているよ。',
      ],
      '町の案内人'
    );
  },
  town_elder: async (g) => {
    await g.say(
      [
        '南の「古の迷宮」の最奥には、幾重にも姿を変える『無限迷宮』の門がある。',
        g.save.chapter >= 3
          ? '時計塔を救ったおぬしなら、あの門番も力を認めてくれるじゃろう。'
          : '今は封印されておるが、学院の試練――時計塔の異変を乗り越えた者に門が開かれると伝えられておるよ。',
      ],
      '町長老'
    );
  },
  town_child: async (g) => {
    await g.say(
      [
        '広場の泉の水、飲むとすっごく元気になるんだよ！',
        '東の蒼霧の森には薬草や樫の枝も落ちてるんだ。調べてみてね。',
      ],
      '町の子ども'
    );
  },
  town_traveler: async (g) => {
    await g.say(
      [
        '南の古の迷宮は薄暗くて魔物も少し手ごわい。',
        '道具屋でポーションや装備を整えてから向かうといいぞ。',
      ],
      '旅の魔導士'
    );
  },
  innkeeper: async (g) => {
    await g.say('いらっしゃい、旅人の宿へようこそ。旅の疲れを癒やしていってね。', '宿屋の主人');
    await g.rest();
  },
  town_merchant: async (g) => {
    await g.say('いらっしゃい！ 旅の支度ならまかせてくれ。', '道具屋');
    await g.shop();
  },
  town_scholar: async (g) => {
    await g.say(
      [
        '学院の外でも、派閥の加護や魔導書で覚えた魔法はそのまま使えるんだ。',
        'もし「無限迷宮」に挑むときも、自分のレベルと装備、それに派閥の力がしっかり活きるはずだよ。',
      ],
      '旅の学者'
    );
  },
  forest_hunter: async (g) => {
    await g.say(
      [
        'この蒼霧の森は魔物が浅い階層に出てくる。Lv1からでも落ち着いて戦えば鍛錬になるぞ。',
        '道の脇には薬草や樫の枝があるから、ついでに集めていくといい。',
      ],
      '森の猟師'
    );
  },
  guild_clerk: async (g) => {
    if (!g.settings.endgame_guild_enabled) {
      await g.say('現在はギルドの依頼受付を一時停止しているの。設定が変わるまで待ってね。', 'ギルド受付嬢');
      return;
    }
    if (g.save.chapter < 3) {
      await g.say(
        [
          '冒険者ギルドへようこそ！',
          '討伐戦レイドとコロシアムは、学院の物語（第3章・虚無の魔導士ノクス）をクリアすると受付できるよ。',
        ],
        'ギルド受付嬢'
      );
      return;
    }
    await g.openGuildCounter();
  },
  forge_master: async (g) => {
    if (!g.settings.endgame_forge_enabled) {
      await g.say('すまんが今は炉の火を落としている。またの機会に来てくれ。', '精錬職人');
      return;
    }
    if (g.save.chapter < 3) {
      await g.say(
        [
          'おう、ここは伝説武具を打つ精錬所だ。',
          '今はまだ早い。時計塔の異変（第3章）を乗り越えてからまた来な！',
        ],
        '精錬職人'
      );
      return;
    }
    await g.openForge();
  },
  labyrinth_keeper: async (g) => {
    if (!g.settings.endgame_labyrinth_enabled) {
      await g.say('……今は無限迷宮と秘境への門が閉じられているようだ。', '迷宮の門番');
      return;
    }
    if (g.save.chapter < 3) {
      await g.say(
        [
          '……ここは古の迷宮の最奥、『無限迷宮』への門。',
          'だが今は封印が固く閉ざされている。',
          '学院の物語を進め、時計塔の異変（第3章・虚無の魔導士ノクス）を乗り越えたとき、この門は開かれよう。',
        ],
        '迷宮の門番'
      );
      return;
    }
    const c = await g.choose('……時計塔を救った者よ。どの試練へ赴く？', ['無限迷宮に挑む', '秘境探索（放置派遣）', 'やめる'], true);
    if (c === 0) await g.labyrinth();
    else if (c === 1) await g.openExpedition();
  },
};

export async function runNpc(g: Game, id: string) {
  const fn = NPCS[id];
  if (fn) await fn(g);
  else await g.say('……。');
}

async function entranceCeremony(g: Game) {
  await g.warp('hall', 9, 6, 3);
  await g.wait(300);
  await g.say(
    [
      '新入生の諸君、入学おめでとう。',
      `わしが学院長の${hm(g)}じゃ。`,
      'ELYSIAは、魔術と知識、そして人と人との繋がりを重んじる学院じゃ。',
      'ここでは、ただ所属するだけでは足りぬ。誰かと出会い、関係を深め、この学院の歴史を共に紡いでいくのじゃ。',
      '知識を求める者も、交流を求める者も。己の才能を磨く者も、まだ見ぬ自分を探す者も。',
      'ELYSIAは、すべての可能性を受け入れよう。……さあ、君たちの物語を始めたまえ！',
    ],
    `学院長 ${hm(g)}`
  );
  g.sfx('chest');
  g.addItem('potion', 3);
  g.save.gold += 100;
  g.fullHeal();
  await g.say([
    '学生証と入学祝い（ポーション×3・100 G）を受け取った！',
    '（中庭の噴水のまわりに、同じ新入生のリオがいるようだ。図書館やほかの施設も見て回ろう）',
  ]);
  await g.saveGame();
}

// ───────────────────────── 看板など ─────────────────────────

export async function runSign(g: Game, id: string) {
  if (id === 'notice') {
    const s = g.save;
    const goal =
      s.chapter >= 3
        ? '【掲示板】学院祭は大成功！ 時計塔を救った英雄に感謝を。\n（門前町のギルド・精錬所・古の迷宮最奥『無限迷宮』が解放されました！）'
        : s.chapter === 2
          ? s.flags.includes('tower_open')
            ? '【掲示板】時計塔に異変あり！ 生徒は近づかないこと。\n（北東の時計塔へ向かおう）'
            : '【掲示板】学院祭開催中！ 大講堂にて学院長の挨拶あり。'
          : !s.flags.includes('forest_briefed')
            ? '【掲示板】課外活動の参加者募集中。詳しくは西の小道のセイラまで。'
            : '【掲示板】課外活動: 星詠みの森の調査。森の奥の守護獣に注意。';
    await g.say(goal);
    return;
  }
  if (id === 'gate_south') {
    await g.say('【道標】\n北：エリシア魔法学院 正門\n西：試験の迷宮　東：蒼霧の森\n南：門前町エリシア・古の迷宮（無限迷宮）');
    return;
  }
  if (id === 'town_sign') {
    await g.say('【門前町エリシア 案内板】\n北：エリシア魔法学院\n北西：旅人の宿　北東：町の道具屋\n南西：冒険者ギルド　南東：精錬所\n東：蒼霧の森　南：古の迷宮（無限迷宮）');
    return;
  }
  if (id === 'book_history') {
    await g.say([
      '『エリシア魔法学院 千年史』',
      '……学院は、魔術と知識、そして人の繋がりを重んじる者たちによって創られた。',
      '……かつて、繋がりを否定し、すべてを虚無に還そうとした魔導士がいた。名をノクスという。',
      '……ノクスは時計塔に封じられ、その封印は星の欠片によって守られている……。',
    ]);
  }
}
