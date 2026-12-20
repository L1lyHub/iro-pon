// index.html の <script id="rules"> だけを抜き出して確かめる。
// 実行: node --test tests/*
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script id="rules">([\s\S]*?)<\/script>/)[1];
const { CHARACTERS, RULES, CHOICES, DEFAULTS, SOUNDS, drawCharacter, pitch, makeSong, mergeSettings, shotSpeedFrom, makeLine, createGame, flowSpeed, fire, step, pointAt, buttonLayout } =
  new Function(`${source}; return { CHARACTERS, RULES, CHOICES, DEFAULTS, SOUNDS, drawCharacter, pitch, makeSong, mergeSettings, shotSpeedFrom, makeLine, createGame, flowSpeed, fire, step, pointAt, buttonLayout };`)();

const LENGTH = 862;
const FRAME = 1 / 60;
const IDS = CHARACTERS.slice(0, 3).map((c) => c.id);

// 毎回同じ並びになる乱数（mulberry32）
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const newGame = (more = {}) => createGame({ ids: IDS, length: LENGTH, random: seeded(1), ...more });

// 条件に合う出来事が起きるまで進める
function runUntil(game, type, limit = 60) {
  const seen = [];
  for (let t = 0; t < limit; t += FRAME) {
    for (const e of step(game, FRAME)) {
      seen.push(e);
      if (e.type === type) return { seconds: t + FRAME, seen };
    }
  }
  throw new Error(`${type} が ${limit} 秒以内に起きない`);
}

// 1 回分を最後まで遊ばせる。pick は押すキャラを返す。think は、飛ばせるようになってから押すまでの秒数
function play(game, { think, pick }) {
  let wait = think;
  let t = 0;
  let firedAt = 0;
  const flights = [];
  for (; game.phase === 'play' && t < 600; t += FRAME) {
    if (!game.shot && (wait -= FRAME) <= 0) {
      fire(game, pick(game));
      firedAt = t;
      wait = think;
    }
    if (step(game, FRAME).some((e) => e.type === 'hit')) flights.push(t - firedAt);
  }
  return { phase: game.phase, seconds: t, left: game.line.length, flights };
}
const right = (game) => game.line[0];

test('キャラの一覧: id が重ならず、絵と色がそろっている', () => {
  assert.equal(new Set(CHARACTERS.map((c) => c.id)).size, CHARACTERS.length);
  for (const c of CHARACTERS) for (const key of ['id', 'name', 'color', 'base', 'note', 'voice', 'eye', 'art']) assert.ok(c[key], `${c.id} の ${key}`);
});

test('makeLine: 個数が合い、一覧の色だけで、同じ色は 3 つまで', () => {
  for (const n of [2, 3, 4]) {
    const ids = CHARACTERS.slice(0, n).map((c) => c.id);
    for (let seed = 0; seed < 200; seed++) {
      const line = makeLine(ids, 30, seeded(seed));
      assert.equal(line.length, 30);
      assert.deepEqual([...new Set(line)].sort(), [...ids].sort());
      for (let i = 3; i < line.length; i++) assert.ok(new Set(line.slice(i - 3, i + 1)).size > 1);
    }
  }
});

test('makeLine: 1 色だけでも止まらない', () => {
  assert.deepEqual(makeLine(['frog'], 5), Array(5).fill('frog'));
});

test('入り口から 5 匹出てくるまでは速く、出きったらすぐ難しさの速さに戻る', () => {
  for (const speed of Object.values(RULES.speeds)) {
    const game = newGame({ speed });
    assert.equal(game.head, 0);
    assert.ok(flowSpeed(game) / RULES.spacing < 2.5, '1 秒に出てくる数');
    let before = flowSpeed(game);
    let fiveAt = 0;
    let settledAt = 0;
    for (let t = 0; t < 8; t += FRAME) {
      step(game, FRAME);
      assert.ok(flowSpeed(game) <= before, '途中で速くならない');
      before = flowSpeed(game);
      if (!fiveAt && game.head > RULES.spacing * 4) fiveAt = t;
      if (!settledAt && before === speed) settledAt = t;
    }
    assert.ok(fiveAt > 1.5 && fiveAt < 2.5, `速さ ${speed}: 5 匹目まで ${fiveAt.toFixed(1)} 秒`);
    assert.ok(settledAt && settledAt - fiveAt < 2.5, `速さ ${speed}: 元の速さまで ${(settledAt - fiveAt).toFixed(1)} 秒`);
  }
});

test('最初の 1 回を押すまでは、つぼの手前で待つ', () => {
  for (const speed of Object.values(RULES.speeds)) {
    const game = newGame({ speed });
    for (let i = 0; i < 60 * 120; i++) step(game, FRAME);
    assert.equal(game.phase, 'play');
    assert.ok(Math.abs(game.head - LENGTH * RULES.wait) < 1);
  }
});

test('どこで消しても、流れが急に速くならない', () => {
  for (const speed of Object.values(RULES.speeds)) {
    for (let head = 40; head < LENGTH - RULES.goal; head += 5) {
      const game = newGame({ speed });
      game.started = true;
      game.head = head;
      const before = flowSpeed(game);
      game.line.shift();
      game.head -= RULES.spacing;
      assert.ok(flowSpeed(game) / before < 1.25, `速さ ${speed}、先頭 ${head}`);
    }
  }
});

test('早く消し続けても、先頭が入り口の中に隠れない', () => {
  for (const speed of Object.values(RULES.speeds)) {
    const game = newGame({ speed });
    let wait = 3;
    while (game.phase === 'play') {
      if (!game.shot && (wait -= FRAME) <= 0) { fire(game, right(game)); wait = 0.4; }
      step(game, FRAME);
      if (game.started && game.phase === 'play') assert.ok(game.head > 0, `速さ ${speed}、残り ${game.line.length}`);
    }
    assert.equal(game.phase, 'clear');
  }
});

test('同じ色なら、先頭と一緒に消えて、次が先頭になる', () => {
  const game = newGame();
  const [first, second] = game.line;
  assert.ok(fire(game, first));
  const { seen } = runUntil(game, 'hit');
  assert.deepEqual(seen.map((e) => e.type), ['hit']);
  assert.equal(game.line.length, 29);
  assert.equal(game.line[0], second);
  assert.equal(game.shot, null);
});

test('違う色なら、減らずにその場で弾かれ、少しだけ間を置いて次を飛ばせる', () => {
  const game = newGame();
  const wrong = IDS.find((id) => id !== game.line[0]);
  fire(game, wrong);
  runUntil(game, 'miss');
  assert.equal(game.line.length, 30);
  assert.equal(game.shot, null);
  assert.equal(fire(game, game.line[0]), false);
  for (let t = 0; t < RULES.daze + FRAME; t += FRAME) step(game, FRAME);
  assert.equal(game.line.length, 30);
  assert.equal(fire(game, game.line[0]), true);
});

test('目を回した絵は、どのキャラも目だけが変わる', () => {
  for (const c of CHARACTERS) {
    const [usual, dizzy] = [drawCharacter(c), drawCharacter(c, true)];
    assert.ok(usual.startsWith(c.art) && dizzy.startsWith(c.art), c.id);
    assert.equal(usual.slice(c.art.length).match(/<circle/g).length, 2, c.id);
    assert.equal(dizzy.slice(c.art.length).match(/<path/g).length, 2, c.id);
  }
});

test('音楽: 16 小節がハ長調の音だけでできていて、くり返しの中に収まる', () => {
  assert.ok(Math.abs(pitch('A4') - 440) < 0.001 && Math.abs(pitch('C5') - 523.25) < 0.01 && Math.abs(pitch('B3') - 246.94) < 0.01);
  const { seconds, tones } = makeSong();
  assert.ok(Math.abs(seconds - (16 * 4 * 60) / 116) < 0.001);
  const inScale = new Set([0, 2, 4, 5, 7, 9, 11]);
  for (const t of tones) {
    const semitones = 12 * Math.log2(t.from / pitch('C4'));
    assert.ok(Math.abs(semitones - Math.round(semitones)) < 0.001 && inScale.has(((Math.round(semitones) % 12) + 12) % 12), `${t.from} Hz`);
    assert.ok(t.at >= 0 && t.length > 0.05 && t.at + t.length < seconds - 0.03, `${t.at} 秒の音がはみ出す`);
  }
  // どこで重なっても、効果音の邪魔をしない大きさ
  for (const { at } of tones) assert.ok(tones.filter((t) => t.at <= at && at < t.at + t.length).reduce((sum, t) => sum + t.volume, 0) < 0.25);
});

test('飛んでいる間は、次を飛ばせない', () => {
  const game = newGame();
  fire(game, game.line[0]);
  step(game, FRAME);
  assert.equal(fire(game, game.line[0]), false);
});

test('先頭がつぼまで来たら終わり、そのあとは飛ばせない', () => {
  const game = newGame();
  game.started = true;
  runUntil(game, 'over');
  assert.equal(game.phase, 'over');
  assert.equal(fire(game, game.line[0]), false);
  for (let i = 0; i < 120; i++) assert.deepEqual(step(game, FRAME), []);
  assert.equal(game.head, LENGTH);
});

test('つぼに着く瞬間に押した正しい色は、間に合う', () => {
  const game = newGame();
  game.started = true;
  game.head = LENGTH - RULES.goal - 0.001;
  fire(game, game.line[0]);
  const events = [...step(game, 0.001), ...step(game, 0.01)];
  assert.deepEqual(events.map((e) => e.type), ['hit']);
  assert.equal(game.phase, 'play');
});

test('列の先頭がどこにいても、処理が遅れても、飛ばしたキャラがすり抜けない', () => {
  for (const head of [-50, 10, 300, 600, LENGTH - RULES.goal - 5]) {
    const game = newGame();
    game.head = head;
    fire(game, game.line[0]);
    let hits = 0;
    for (let i = 0; i < 40; i++) hits += step(game, 0.05).filter((e) => e.type === 'hit').length;
    assert.equal(hits, 1, `head=${head}`);
  }
});

test('2 色・3 色・4 色のどれでも、色を見て押せば 1 回分を終えられる', () => {
  for (const n of [2, 3, 4]) {
    const ids = CHARACTERS.slice(0, n).map((c) => c.id);
    const game = newGame({ ids });
    const result = play(game, { think: 1, pick: right });
    assert.equal(result.phase, 'clear');
    assert.equal(result.left, 0);
  }
});

test('飛んでいる時間は、目で追えて、待たせすぎない', () => {
  // 先頭が入り口の近くにいる間は遠いので、長めになる
  for (const speed of Object.values(RULES.speeds)) {
    const { flights } = play(newGame({ speed }), { think: 1, pick: right });
    const average = flights.reduce((a, b) => a + b) / flights.length;
    assert.ok(average > 0.45 && average < 1.6, `速さ ${speed}: 平均 ${average.toFixed(2)} 秒`);
    assert.ok(Math.max(...flights) < 1.7, `速さ ${speed}: 最長 ${Math.max(...flights).toFixed(2)} 秒`);
  }
});

test('でたらめに連打するより、色を見て押すほうが早く終わる', () => {
  const speed = RULES.speeds.slow;
  const random = seeded(7);
  const mash = play(newGame({ speed }), { think: 0.1, pick: () => IDS[Math.floor(random() * 3)] });
  const look = play(newGame({ speed }), { think: 0.8, pick: right });
  assert.equal(look.phase, 'clear');
  assert.ok(mash.phase === 'over' || mash.seconds > look.seconds, `連打 ${mash.seconds.toFixed(0)} 秒、見て押す ${look.seconds.toFixed(0)} 秒`);
});

test('pointAt: 区切りの間をつなぎ、両端からはみ出さない', () => {
  const points = [[0, 0], [10, 0], [10, 20]];
  assert.deepEqual(pointAt(points, 2, 1), [5, 0]);
  assert.deepEqual(pointAt(points, 2, 3), [10, 10]);
  assert.deepEqual(pointAt(points, 2, -5), [0, 0]);
  assert.deepEqual(pointAt(points, 2, 99), [10, 20]);
});

test('buttonLayout: 横 1 列は 4 つまで、はみ出さない', () => {
  const rows = (n) => buttonLayout(n, 390, 150).rows;
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9].map(rows), [[2], [3], [4], [3, 2], [3, 3], [4, 3], [4, 4], [3, 3, 3]]);
  for (const n of [2, 3, 4, 5, 8]) {
    for (const [w, h] of [[320, 120], [390, 150], [640, 230], [300, 320]]) {
      const b = buttonLayout(n, w, h);
      assert.ok(b.width * b.rows[0] <= w && b.height * b.rows.length <= h, `${n} 個、${w}×${h}`);
      assert.ok(b.height > 0);
    }
  }
});

test('選べるもの: はじめの設定が選択肢の中にあり、色の数は一覧の数まで', () => {
  for (const [key, value] of Object.entries(DEFAULTS)) assert.ok(CHOICES[key].includes(value), key);
  assert.deepEqual(Object.keys(CHOICES), Object.keys(DEFAULTS));
  assert.deepEqual(CHOICES.kinds, [2, 3, 4]);
  assert.equal(CHOICES.kinds.at(-1), CHARACTERS.length);
});

test('mergeSettings: あとのものを優先し、おかしな値は無視する', () => {
  assert.deepEqual(mergeSettings(), DEFAULTS);
  assert.deepEqual(mergeSettings(null, {}), DEFAULTS);
  assert.deepEqual(mergeSettings({ speed: 'slow', kinds: 2, count: 10, sound: 'off' }), { speed: 'slow', kinds: 2, count: 10, sound: 'off' });
  assert.deepEqual(mergeSettings({ speed: 'slow', kinds: 2 }, { kinds: '4' }), { speed: 'slow', kinds: 4, count: DEFAULTS.count, sound: DEFAULTS.sound });
  assert.deepEqual(mergeSettings({ speed: 'toString', kinds: 99, count: 15, sound: 'loud' }), DEFAULTS);
  for (const broken of ['slow', 3, [], true]) assert.deepEqual(mergeSettings(broken), DEFAULTS);
});

test('効果音: 高さ・長さ・大きさが、スマホで無理なく鳴る範囲にある', () => {
  for (const [name, make] of Object.entries(SOUNDS)) {
    for (const character of CHARACTERS) {
      const tones = make(character);
      assert.ok(tones.length > 0, name);
      for (const t of tones) {
        for (const hz of t.formants ?? [t.from, t.to]) assert.ok(hz >= 200 && hz <= 3000, `${name}: ${hz} Hz`);
        assert.ok(t.at >= 0 && t.length >= 0.05 && t.length <= 1, `${name}: 長さ`);
        assert.ok((t.hold ?? 0) < 1, `${name}: 伸ばす割合`);
      }
      // 重なって鳴る音を全部足しても、割れない大きさ
      assert.ok(tones.reduce((sum, t) => sum + t.volume, 0) < 1.2, `${name}: 大きさ`);
    }
  }
});

test('効果音: 鳴き声は 2 音で短く、キャラごとに違う', () => {
  for (const { id, voice } of CHARACTERS) {
    assert.equal(voice.length, 2, id);
    assert.ok(voice[1].at >= voice[0].length, `${id}: 2 音が重ならない`);
    assert.ok(voice[1].at + voice[1].length < 0.35, `${id}: 長さ`);
  }
  assert.equal(new Set(CHARACTERS.map(({ voice }) => JSON.stringify(voice))).size, CHARACTERS.length);
});

test('効果音: 消える音は、キャラごとに高さが違う', () => {
  const heights = CHARACTERS.map((character) => SOUNDS.hit(character)[0].to);
  assert.equal(new Set(heights).size, CHARACTERS.length);
});

test('shotSpeedFrom: 範囲の中の数だけを使う', () => {
  assert.equal(shotSpeedFrom('360'), 360);
  for (const bad of [undefined, '', 'abc', '5', '99999']) assert.equal(shotSpeedFrom(bad), RULES.shotSpeed);
});

test('どの設定の組み合わせでも、前のが消えてから 1 秒で押せばクリアできる', () => {
  for (const speed of CHOICES.speed) for (const kinds of CHOICES.kinds) for (const count of CHOICES.count) {
    const game = newGame({ ids: CHARACTERS.slice(0, kinds).map((c) => c.id), speed: RULES.speeds[speed], count });
    assert.equal(play(game, { think: 1, pick: right }).phase, 'clear', `${speed}・${kinds} 色・${count} 匹`);
  }
});
