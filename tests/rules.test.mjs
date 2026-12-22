// index.html の <script id="rules"> だけを抜き出して確かめる。
// 実行: node --test tests/*
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script id="rules">([\s\S]*?)<\/script>/)[1];
const { CHARACTERS, RULES, CHOICES, DEFAULTS, SOUNDS, drawCharacter, pitch, makeSong, mergeSettings, shotSpeedFrom, makeLine, createGame, createSixty, createEndless, castOf, timeUp, scoreOf, scoreText, hasRecord, recordKey, RECORD_COLUMNS, recordTable, cleanRecords, addRecord, flowSpeed, fire, step, pointAt, buttonLayout, pickButton } =
  new Function(`${source}; return { CHARACTERS, RULES, CHOICES, DEFAULTS, SOUNDS, drawCharacter, pitch, makeSong, mergeSettings, shotSpeedFrom, makeLine, createGame, createSixty, createEndless, castOf, timeUp, scoreOf, scoreText, hasRecord, recordKey, RECORD_COLUMNS, recordTable, cleanRecords, addRecord, flowSpeed, fire, step, pointAt, buttonLayout, pickButton };`)();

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

// speed だけを渡しても、その速さの続けて飛ばせる数になる
const levelOf = (speed) => Object.keys(RULES.speeds).find((level) => RULES.speeds[level] === speed);
const newGame = (more = {}) => createGame({ ids: IDS, length: LENGTH, random: seeded(1), level: levelOf(more.speed), ...more });
const countingSixty = (more = {}) => createSixty({ ids: IDS, length: LENGTH, random: seeded(1), ...more });
// 3・2・1 と数え終わって、時間を計り始めたところ
const newSixty = (more) => { const game = countingSixty(more); while (game.phase === 'ready') step(game, FRAME); return game; };

const FIVE = CHARACTERS.map((c) => c.id);
const newEndless = (more = {}) => createEndless({ ids: FIVE, length: LENGTH, random: seeded(1), ...more });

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

// 1 回分を最後まで遊ばせる。pick は押すキャラを返す。think は、飛ばしてから次を押すまでの秒数
function play(game, { think, pick }) {
  let wait = think;
  let t = 0;
  const fired = [];
  const flights = [];
  for (; game.phase === 'play' && t < 600; t += FRAME) {
    if ((wait -= FRAME) <= 0 && fire(game, pick(game))) {
      fired.push(t);
      wait = think;
    }
    for (const e of step(game, FRAME)) {
      if (e.type === 'hit' || e.type === 'miss') flights.push(t - fired.shift());
      if (e.type === 'sweep') fired.splice(e.at, 1);
    }
  }
  return { phase: game.phase, seconds: t, left: game.line.length, flights };
}
const right = (game) => game.line[game.shots.length]; // 飛んでいる分の、次のキャラ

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

test('入り口から 6 匹走って出てきて、出きったらすぐ難しさの速さに戻る', () => {
  for (const speed of Object.values(RULES.speeds)) {
    const game = newGame({ speed });
    assert.equal(game.head, 0);
    let before = flowSpeed(game);
    let lastAt = 0;
    let settledAt = 0;
    for (let t = 0; t < 10; t += FRAME) {
      step(game, FRAME);
      assert.ok(flowSpeed(game) <= before, '途中で速くならない');
      before = flowSpeed(game);
      if (!lastAt && game.head > RULES.spacing * (RULES.enterCount - 1)) lastAt = t;
      if (!settledAt && before === speed) settledAt = t;
    }
    assert.ok(lastAt > 1 && lastAt < 1.6, `速さ ${speed}: 6 匹目まで ${lastAt.toFixed(1)} 秒`);
    assert.ok(settledAt && settledAt - lastAt < 1.3, `速さ ${speed}: 元の速さまで ${(settledAt - lastAt).toFixed(1)} 秒`);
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
  for (const make of [...Object.values(RULES.speeds).map((speed) => () => newGame({ speed })), newSixty]) {
    for (let head = 40; head < LENGTH - RULES.goal; head += 5) {
      const game = make();
      game.started = true;
      game.head = head;
      const before = flowSpeed(game);
      game.line.shift();
      game.hits += 1;
      game.head -= RULES.spacing;
      assert.ok(flowSpeed(game) / before < 1.25, `速さ ${game.speed}、先頭 ${head}`);
    }
  }
});

test('早く消し続けても、先頭が入り口の中に隠れない', () => {
  for (const speed of Object.values(RULES.speeds)) {
    const game = newGame({ speed });
    let wait = 3;
    while (game.phase === 'play') {
      if ((wait -= FRAME) <= 0 && fire(game, right(game))) wait = 0;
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
  assert.deepEqual(game.shots, []);
});

test('違う色なら、減らずにその場で弾かれ、少しだけ間を置いて次を飛ばせる', () => {
  const game = newGame();
  const wrong = IDS.find((id) => id !== game.line[0]);
  fire(game, wrong);
  runUntil(game, 'miss');
  assert.equal(game.line.length, 30);
  assert.deepEqual(game.shots, []);
  assert.equal(fire(game, game.line[0]), false);
  for (let t = 0; t < RULES.daze + FRAME; t += FRAME) step(game, FRAME);
  assert.equal(game.line.length, 30);
  assert.equal(fire(game, game.line[0]), true);
});

test('違う色がぶつかると列が少し遅くなり、次を飛ばせるときには元の速さに戻っている', () => {
  for (const speed of Object.values(RULES.speeds)) {
    const game = newGame({ speed });
    game.head = 400;
    fire(game, IDS.find((id) => id !== game.line[0]));
    assert.equal(flowSpeed(game), speed, '飛んでいる間は変わらない');
    runUntil(game, 'miss');
    assert.ok(Math.abs(flowSpeed(game) - speed * RULES.bump) < 0.001);
    let before = flowSpeed(game);
    while (game.daze > 0) {
      step(game, FRAME);
      assert.ok(flowSpeed(game) >= before && flowSpeed(game) <= speed);
      before = flowSpeed(game);
    }
    assert.equal(before, speed);
    assert.ok(fire(game, game.line[0]));
    runUntil(game, 'hit');
    assert.equal(flowSpeed(game), speed, '同じ色なら遅くならない');
  }
});

test('わざと違う色をぶつけ続けても、つぼに着くのを 2 割ほどしか遅らせられない', () => {
  const secondsToOver = (speed, wrong) => {
    const game = newGame({ speed });
    game.started = true;
    let t = 0;
    for (; game.phase === 'play'; t += FRAME) {
      if (wrong) fire(game, IDS.find((id) => id !== game.line[0]));
      step(game, FRAME);
    }
    assert.equal(game.line.length, 30);
    return t;
  };
  for (const speed of [RULES.speeds.normal, RULES.speeds.fast]) {
    const ratio = secondsToOver(speed, true) / secondsToOver(speed, false);
    assert.ok(ratio > 1.05 && ratio < 1.25, `速さ ${speed}: ${ratio.toFixed(2)} 倍`);
  }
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

test('続けて 6 匹まで、間を置かずに飛ばせて、重ならずに出て、先頭から順に当たる', () => {
  const game = newGame();
  game.head = 400;
  const order = game.line.slice(0, 6);
  for (const id of order) assert.ok(fire(game, id));
  assert.equal(fire(game, game.line[6]), false, '7 匹目は飛ばせない');
  game.shots.forEach((shot, i) => assert.equal(shot.pos, LENGTH + i * RULES.spacing));
  const hits = [];
  for (let s = 0; s < 3; s += FRAME) hits.push(...step(game, FRAME));
  assert.deepEqual(hits.map((e) => [e.type, e.id]), order.map((id) => ['hit', id]));
  assert.equal(game.line.length, 24);
});

test('見えているキャラの色を、人の速さで続けて押したら、1 回も捨てられない', () => {
  for (const make of [newSixty, () => newGame({ level: 'normal' }), () => newGame({ level: 'fast' })]) for (let seed = 0; seed < 20; seed++) {
    const random = seeded(seed);
    const game = make();
    let wait = 1;
    let last = null;
    while (game.phase === 'play' && !timeUp(game)) {
      const next = right(game);
      const seen = next && game.head - game.shots.length * RULES.spacing > 18; // 入り口の外に出ているか
      if ((wait -= FRAME) <= 0 && seen) {
        assert.ok(fire(game, next), `${game.time.toFixed(1)} 秒、飛んでいる数 ${game.shots.length}`);
        last = next;
        wait = right(game) === last ? 0.14 + random() * 0.05 : 0.22 + random() * 0.3; // 同じ色が続くときは、素早く 2 度押しする
      }
      step(game, FRAME);
    }
  }
});

test('1 匹まちがえたら、もう当たらない後ろのキャラも一緒に弾かれ、すぐ押し直した正しい色は残る', () => {
  const set = (ids) => { const game = newGame(); game.head = 400; game.line.splice(0, 4, 'frog', 'chick', 'octopus', 'frog'); ids.forEach((id) => assert.ok(fire(game, id))); return game; };
  // 先頭だけ押しまちがえて、次の 2 匹の分をそのまま押した
  const slip = set(['octopus', 'chick', 'octopus']);
  step(slip, 0.2);
  while (slip.shots.length === 3) step(slip, FRAME);
  assert.deepEqual([slip.shots.length, slip.line.length], [0, 30]);
  // まちがえたあと、すぐ先頭から押し直した
  const fixed = set(['chick', 'frog', 'octopus', 'chick']);
  const events = [];
  while (fixed.line.length === 30) events.push(...step(fixed, FRAME).map((e) => [e.type, e.id, e.at]));
  assert.deepEqual(events, [['miss', 'chick', undefined], ['sweep', 'octopus', 1], ['hit', 'frog', undefined]]);
  assert.deepEqual(fixed.shots.map((s) => s.id), ['chick']);
  runUntil(fixed, 'hit');
  assert.equal(fixed.line.length, 28);
});

test('「ゆっくり」は 1 匹ずつ。飛んでいる間に何度押しても、余分に飛ばず、弾かれない', () => {
  assert.deepEqual(Object.keys(RULES.maxShots), Object.keys(RULES.speeds));
  const game = newGame({ level: 'slow' });
  assert.equal(game.speed, RULES.speeds.slow);
  game.head = 400;
  const [first, second] = game.line;
  assert.ok(fire(game, first));
  const seen = [];
  while (!seen.length) {
    for (const id of IDS) assert.equal(fire(game, id), false);
    seen.push(...step(game, FRAME).map((e) => e.type));
  }
  assert.deepEqual(seen, ['hit']);
  assert.ok(fire(game, second), '消えたら、すぐ次を飛ばせる');
});

test('まだ入り口から出てきていないキャラの分は、飛ばせない', () => {
  const game = newGame();
  assert.ok(fire(game, right(game)));
  assert.equal(fire(game, right(game)), false);
  game.head = RULES.spacing;
  assert.ok(fire(game, right(game)));
});

test('残りの数より多くは飛ばせない', () => {
  const game = newGame({ count: 1 });
  game.head = 400;
  assert.ok(fire(game, right(game)));
  assert.equal(fire(game, IDS[0]), false);
});

test('途中の 1 匹だけ違う色なら、それだけ弾かれて、あとのキャラは先頭に当たる', () => {
  const game = newGame();
  game.head = 400;
  const wrong = IDS.find((id) => id !== game.line[0]);
  game.shots = [{ id: wrong, pos: 700 }, { id: game.line[0], pos: 800 }];
  const seen = [];
  for (let t = 0; t < 2; t += FRAME) seen.push(...step(game, FRAME).map((e) => e.type));
  assert.deepEqual(seen, ['miss', 'hit']);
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

test('「ゆっくり」は、つぼまで来ても終わらず、始まりに待つところまでなめらかに戻り、押すまで止まる', () => {
  const game = newGame({ level: 'slow' });
  game.started = true;
  game.guide = false;
  runUntil(game, 'push', 100);
  assert.equal(game.guide, true, '押すボタンをまた教える');
  let seconds = 0;
  let moved = 350 * FRAME; // 飛ぶキャラ（480）より、はっきり遅い
  while (game.push > 0) {
    const before = game.head;
    assert.deepEqual(step(game, FRAME), [], '押し戻しは 1 回だけ起きる');
    assert.ok(game.head < before && before - game.head < moved, 'だんだんゆっくりになる');
    moved = before - game.head;
    seconds += FRAME;
  }
  assert.ok(moved < 20 * FRAME, '止まる直前は、列の流れと同じくらいゆっくり');
  assert.ok(seconds > 1.6 && seconds < 2.4, `${seconds.toFixed(2)} 秒`);
  const rest = LENGTH * RULES.wait;
  for (let t = 0; t < 60; t += FRAME) assert.deepEqual(step(game, FRAME), []);
  assert.ok(Math.abs(game.head - rest) < 0.01, '止まって待つ');
  // 違う色でも、押せばまた流れる。教えるのは、正しく消せるまで続ける
  fire(game, IDS.find((id) => id !== game.line[0]));
  runUntil(game, 'miss');
  assert.ok(game.head > rest);
  assert.equal(game.guide, true);
  for (let t = 0; t < RULES.daze + FRAME; t += FRAME) step(game, FRAME);
  fire(game, game.line[0]);
  runUntil(game, 'hit');
  assert.equal(game.guide, false);
});

test('違う色で弾かれたら、どの遊び方でも、次の 1 匹を消せるまで、正しいものを教える', () => {
  const common = { ids: CHARACTERS.map((c) => c.id), length: 862 };
  const games = [...CHOICES.speed.map((level) => createGame({ ...common, level })), createSixty(common), createEndless(common)];
  for (const game of games) {
    const run = (type) => { for (let i = 0; i < 1200; i++) if (step(game, 1 / 60).some((e) => e.type === type)) return; assert.fail(type + ' が来ない'); };
    const ready = () => { for (let i = 0; i < 1200 && (game.phase === 'ready' || game.daze > 0 || game.head < RULES.spacing); i++) step(game, 1 / 60); };
    const wrong = () => game.ids.find((id) => id !== game.line[0]);
    ready();
    assert.ok(fire(game, game.line[0]));
    run('hit');
    assert.equal(game.guide, false, '消せたあとは教えない');
    for (let i = 0; i < 2; i++) {
      ready();
      assert.ok(fire(game, wrong()));
      run('miss');
      assert.equal(game.guide, true, `${i + 1} 回目に弾かれたとき`);
    }
    ready();
    assert.ok(fire(game, game.line[0]));
    run('hit');
    assert.equal(game.guide, false, '消せたら、教えるのをやめる');
  }
});

test('「ゆっくり」は、違う色ばかり押しても、終わりにならない。ほかの速さは終わる', () => {
  assert.deepEqual(RULES.pushBack, { slow: true, normal: false, fast: false });
  const game = newGame({ level: 'slow' });
  let pushes = 0;
  for (let t = 0; t < 300; t += FRAME) {
    fire(game, IDS.find((id) => id !== game.line[0]));
    pushes += step(game, FRAME).filter((e) => e.type === 'push').length;
    assert.ok(game.phase === 'play' && game.head < LENGTH && game.head >= 0);
  }
  assert.ok(pushes > 8, `${pushes} 回`);
});

test('押し戻されている途中でも、同じ色なら消える', () => {
  const game = newGame({ level: 'slow' });
  game.started = true;
  runUntil(game, 'push', 100);
  assert.ok(fire(game, game.line[0]));
  assert.deepEqual(runUntil(game, 'hit', 3).seen.map((e) => e.type), ['hit']);
  assert.equal(game.line.length, 29);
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
  for (const head of [0, 10, 300, 600, LENGTH - RULES.goal - 5]) {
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

test('でたらめに連打するより、色を見て 0.5 秒ごとに押すほうが早く終わる', () => {
  for (const speed of Object.values(RULES.speeds)) for (const kinds of CHOICES.kinds) {
    const ids = CHARACTERS.slice(0, kinds).map((c) => c.id);
    const look = play(newGame({ ids, speed }), { think: speed === RULES.speeds.slow ? 1 : 0.5, pick: right });
    assert.equal(look.phase, 'clear');
    const mash = Array.from({ length: 20 }, (_, i) => {
      const random = seeded(i + 1);
      return play(newGame({ ids, speed, random: seeded(i + 100) }), { think: 0.1, pick: () => ids[Math.floor(random() * kinds)] });
    }).filter((r) => r.phase === 'clear');
    const average = mash.reduce((sum, r) => sum + r.seconds, 0) / mash.length;
    assert.ok(!mash.length || average > look.seconds, `速さ ${speed}・${kinds} 色: 連打 ${average.toFixed(0)} 秒、見て押す ${look.seconds.toFixed(0)} 秒`);
  }
});

test('時間: 始まってから、消し終わるか終わりになるまでを数える', () => {
  const cleared = newGame();
  assert.equal(cleared.time, 0);
  const { phase, seconds } = play(cleared, { think: 1, pick: right });
  assert.equal(phase, 'clear');
  assert.ok(Math.abs(cleared.time - seconds) < 0.001);
  const over = newGame();
  over.started = true;
  runUntil(over, 'over');
  for (const game of [cleared, over]) {
    const { time } = game;
    step(game, 1);
    assert.equal(game.time, time, '終わったあとは数えない');
  }
});

test('記録: 「ゆっくり」は、時間も記録も出さない', () => {
  assert.deepEqual(CHOICES.speed.map((speed) => hasRecord({ mode: 'thirty', speed })), [false, true, true]);
  assert.ok(CHOICES.speed.every((speed) => hasRecord({ mode: 'sixty', speed })), '「60びょう」は速さを選ばないので、前に選んだ速さによらず出す');
  assert.ok(CHOICES.speed.every((speed) => hasRecord({ mode: 'endless', speed })));
});

test('記録: 遊び方・速さ・色の数の組み合わせごとに分かれる。「60びょう」は速さで分けず、「ちょうせん」は 1 つだけ', () => {
  const keys = (mode) => new Set(CHOICES.speed.flatMap((speed) => CHOICES.kinds.map((kinds) => recordKey({ mode, speed, kinds }))));
  assert.equal(keys('thirty').size, 9);
  assert.equal(keys('sixty').size, 3);
  assert.equal(keys('endless').size, 1);
  assert.equal(new Set(CHOICES.mode.flatMap((mode) => [...keys(mode)])).size, 13);
  assert.equal(recordKey({ ...DEFAULTS, mode: 'sixty' }), '60-3');
  assert.equal(recordKey({ ...DEFAULTS, speed: 'normal', sound: 'off' }), '30-normal-3', '公開したあとに変えると、前の記録が消えたように見える');
});

test('記録: 「30ぴき」は短くなったときだけ新しくなり、画面に出る 0.1 秒の単位で比べる', () => {
  const score = (time) => scoreOf({ ...newGame(), time });
  const first = addRecord({ other: 9 }, 'a', score(30.26));
  assert.deepEqual(first, { score: 30.3, isNew: true, best: 30.3, records: { other: 9, a: 30.3 } });
  for (const seconds of [30.26, 30.34, 45]) {
    const again = addRecord(first.records, 'a', score(seconds));
    assert.deepEqual([again.isNew, again.best, again.records], [false, 30.3, first.records]);
  }
  assert.deepEqual(addRecord(first.records, 'a', score(30.2)).records, { other: 9, a: 30.2 });
});

test('記録: 「60びょう」は、消した数が増えたときだけ新しくなる', () => {
  const more = { more: true };
  const first = addRecord({ other: 9 }, 'a', scoreOf({ ...newSixty(), hits: 40, time: 60.5 }), more);
  assert.deepEqual(first, { score: 40, isNew: true, best: 40, records: { other: 9, a: 40 } });
  for (const hits of [40, 39, 1]) assert.deepEqual(addRecord(first.records, 'a', hits, more), { score: hits, isNew: false, best: 40, records: first.records });
  assert.deepEqual(addRecord(first.records, 'a', 41, more).records, { other: 9, a: 41 });
});

test('記録の一覧: 記録を残す組み合わせが、1 つずつ、もれなく出る。まだないところは null', () => {
  // どの組み合わせにも違う値を入れて、一覧に全部出てくるかを見る
  const records = {};
  for (const mode of CHOICES.mode) for (const speed of CHOICES.speed) for (const kinds of CHOICES.kinds) {
    if (hasRecord({ mode, speed })) records[recordKey({ mode, speed, kinds })] ??= Object.keys(records).length + 1;
  }
  const { endless, ...others } = records;
  const shown = recordTable(records).flatMap((row) => row.scores);
  assert.ok(endless);
  assert.deepEqual([...shown].sort((a, b) => a - b), Object.values(others).sort((a, b) => a - b));
  assert.deepEqual(recordTable(records).map((row) => row.kinds), CHOICES.kinds);
  assert.deepEqual(RECORD_COLUMNS, [{ mode: 'thirty', speed: 'normal' }, { mode: 'thirty', speed: 'fast' }, { mode: 'sixty' }]);
  const key = recordKey({ mode: 'thirty', speed: 'fast', kinds: 3 });
  assert.deepEqual(recordTable({ [key]: 24.1 }), [{ kinds: 2, scores: [null, null, null] }, { kinds: 3, scores: [null, 24.1, null] }, { kinds: 4, scores: [null, null, null] }]);
});

test('記録: 数え方の言葉が、数に合う', () => {
  const say = (n) => scoreText('sixty', n).join('');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 23, 47, 100, 116].map(say), ['1ぴき', '2ひき', '3びき', '4ひき', '5ひき', '6ぴき', '7ひき', '8ぴき', '9ひき', '10ぴき', '23びき', '47ひき', '100ぴき', '116ぴき']);
  assert.equal(scoreText('thirty', 30).join(''), '30.0びょう');
});

test('記録: 保存した値がこわれていても、使えるものだけを残す', () => {
  for (const broken of [null, undefined, 5, true, []]) assert.deepEqual(cleanRecords(broken), {});
  assert.deepEqual(cleanRecords({ a: 12.3, b: '12', c: null, d: -1, e: 0, f: { g: 1 } }), { a: 12.3 });
  assert.deepEqual(cleanRecords('abc'), {});
});

test('「60びょう」: 60 秒で終わり、その間は列が途切れない。同じ色は 3 つまで', () => {
  for (const think of [0, 0.5, 1, 3]) {
    const game = newSixty();
    const seen = [...game.line];
    let wait = think;
    let t = 0;
    for (; game.phase === 'play' && t < 100; t += FRAME) {
      if ((wait -= FRAME) <= 0 && fire(game, right(game))) wait = think;
      const before = game.hits;
      step(game, FRAME);
      if (game.hits > before) seen.push(...game.line.slice(before - game.hits));
      assert.equal(game.line.length, RULES.sixty.ahead);
      assert.ok(game.head - (game.line.length - 1) * RULES.spacing < 0, '列の後ろが、入り口の中に隠れている');
    }
    assert.equal(game.phase, 'clear');
    assert.ok(t >= 60 && t < 62, `${t} 秒`);
    assert.equal(seen.length, game.hits + RULES.sixty.ahead);
    for (let i = 3; i < seen.length; i++) assert.ok(new Set(seen.slice(i - 3, i + 1)).size > 1);
  }
});

test('「60びょう」: 速く消すほど流れが速くなり、下限と上限の間に収まる。手を止めると、下限に戻る', () => {
  const { speed: slowest, top } = RULES.sixty;
  const paceOf = (think) => {
    const game = newSixty();
    const seen = [];
    let wait = think;
    while (game.time < 40) {
      if ((wait -= FRAME) <= 0 && fire(game, right(game))) wait = think;
      const before = game.speed;
      step(game, FRAME);
      assert.ok(game.speed >= slowest - 0.001 && game.speed <= top + 0.001, `流れ ${game.speed}`);
      assert.ok(Math.abs(game.speed - before) < 3, `1 コマで ${before} から ${game.speed} に変わった`);
      if (game.time > 15) seen.push(game.speed);
    }
    return { game, average: seen.reduce((a, b) => a + b, 0) / seen.length };
  };
  const [quick, normal, slow] = [0.2, 0.6, 2].map(paceOf);
  assert.ok(quick.average > normal.average * 1.3 && normal.average > slow.average * 1.3, [quick, normal, slow].map((r) => r.average.toFixed(0)).join('、'));
  quick.game.shots = [];
  for (let s = 0; s < 8; s += FRAME) step(quick.game, FRAME);
  assert.ok(quick.game.speed < slowest + 2, `止めたあと ${quick.game.speed}`);
});

test('「60びょう」: ふつうに速く押す人の先頭は、入り口に張り付かず、つぼにも着かない', () => {
  for (const think of [0.45, 0.7, 1]) {
    const game = newSixty();
    const heads = [];
    let wait = think;
    while (game.phase === 'play') {
      if ((wait -= FRAME) <= 0 && fire(game, right(game))) wait = think;
      assert.ok(!step(game, FRAME).some((e) => e.type === 'push'));
      if (game.time > 12) heads.push(game.head / LENGTH);
    }
    const average = heads.reduce((a, b) => a + b, 0) / heads.length;
    assert.ok(average > 0.25 && average < 0.6, `${think} 秒ごと: 道の ${(average * 100).toFixed(0)}%`);
  }
});

test('「60びょう」: 弾かれると、流れの勢いが落ちる', () => {
  const game = newSixty();
  let wait = 0.3;
  while (game.time < 15) { if ((wait -= FRAME) <= 0 && fire(game, right(game))) wait = 0.3; step(game, FRAME); }
  game.shots = [];
  const before = game.tempo;
  fire(game, IDS.find((id) => id !== game.line[0]));
  runUntil(game, 'miss');
  assert.ok(game.tempo < before * RULES.pace.slip);
});

test('「60びょう」: 3・2・1 と数える間に 10 匹が並び、その間は時間が減らない', () => {
  const game = countingSixty();
  const seen = [];
  let t = 0;
  let before = 0;
  for (; game.phase === 'ready'; t += FRAME) {
    seen.push(...step(game, FRAME).map((e) => [e.type, e.left, Math.round(t)]));
    assert.ok(game.head >= before && game.head - before <= RULES.sixty.run * FRAME + 0.001, '戻ったり、跳んだりしない');
    before = game.head;
  }
  assert.deepEqual(seen, [['count', 3, 0], ['count', 2, 1], ['count', 1, 2], ['start', undefined, 3]]);
  assert.ok(Math.abs(t - 3) < 0.05, `${t} 秒`);
  assert.equal(game.time, 0);
  assert.ok(game.head - 9 * RULES.spacing > RULES.spacing * 0.3 && game.head - 10 * RULES.spacing < RULES.spacing * 0.6, `先頭 ${game.head}`);
  const { head } = game;
  step(game, FRAME);
  assert.ok(game.time > 0 && game.head - head < 2 * RULES.sixty.speed * FRAME, '始まっても、急に流れない');
});

test('「60びょう」: 数えている間は飛ばせない。「どん！」の少し前に押した分は、始まってから当たる', () => {
  const game = countingSixty();
  while (game.ready > RULES.sixty.early + FRAME) { assert.equal(fire(game, right(game)), false); step(game, FRAME); }
  while (game.ready > RULES.sixty.early) step(game, FRAME);
  assert.equal(game.phase, 'ready');
  assert.ok(fire(game, right(game)));
  const { seen } = runUntil(game, 'hit');
  assert.deepEqual(seen.map((e) => e.type), ['start', 'hit']);
  assert.ok(game.time > 0 && game.hits === 1);
});

test('「30ぴき」は、数えずにすぐ始まる', () => {
  for (const level of CHOICES.speed) assert.equal(newGame({ level }).phase, 'play');
});

test('「60びょう」: つぼまで来ると 5 匹ぶん押し戻され、止まらずに続く', () => {
  const game = newSixty();
  game.started = true;
  runUntil(game, 'push');
  const top = game.head;
  assert.ok(game.guide, '次に押すボタンを光らせる');
  let low = top;
  let t = 0;
  for (; game.push > 0; t += FRAME) { step(game, FRAME); low = Math.min(low, game.head); }
  assert.ok(Math.abs(top - low - 5 * RULES.spacing) < 2, `${top - low}`);
  assert.ok(t < 2.2, `${t} 秒`);
  for (let i = 0; i < 30; i++) step(game, FRAME);
  assert.ok(game.head > low + 8, '押されるのを待たずに、また流れる');
  assert.equal(runUntil(game, 'clear').seen.some((e) => e.type === 'over'), false);
});

test('「60びょう」: 時間が来たら飛ばせない。飛んでいる途中のキャラは、当たるまで待って数える', () => {
  const game = newSixty();
  while (game.time < 5) step(game, FRAME);
  game.time = 59.99;
  assert.ok(fire(game, right(game)));
  step(game, FRAME);
  assert.ok(timeUp(game) && game.phase === 'play');
  assert.equal(fire(game, right(game)), false);
  assert.deepEqual(runUntil(game, 'clear', 2).seen.map((e) => e.type), ['hit', 'clear']);
  assert.equal(scoreOf(game), 1);
});

test('「60びょう」: 何も押さなくても、60 秒で終わる', () => {
  const game = newSixty();
  const { seconds } = runUntil(game, 'clear', 61);
  assert.ok(Math.abs(seconds - 60) < 0.1);
  assert.equal(scoreOf(game), 0);
});

test('「60びょう」: 早く押すほど多く消せて、でたらめな連打より、色を見て 0.7 秒ごとに押すほうが多い', () => {
  const hits = (think, pick) => { const game = newSixty(); play(game, { think, pick }); return game.hits; };
  const [quick, normal, slow, child] = [0.35, 0.7, 1, 2].map((think) => hits(think, right));
  assert.ok(quick > normal && normal > slow && slow > child, [quick, normal, slow, child].join('、'));
  const random = seeded(5);
  const mash = hits(0, () => IDS[Math.floor(random() * IDS.length)]);
  assert.ok(normal > mash * 1.1, `連打 ${mash}、0.7 秒 ${normal}`);
});

// 見えているキャラだけを、think 秒ごとに押す
const lookAndPress = (game, think) => play(game, { think, pick: (g) => (g.head - g.shots.length * RULES.spacing > 18 ? right(g) : null) });

test('「ちょうせん」: 列が途切れず、1 匹消すごとに下限の速さが上がり、つぼに着いたら終わる', () => {
  const game = newEndless();
  const { speed, gain, top } = RULES.endless;
  let before = game.slowest;
  assert.equal(before, speed);
  let wait = 0.5;
  while (game.phase === 'play' && game.time < 600) {
    if ((wait -= FRAME) <= 0 && fire(game, right(game))) wait = 0.5;
    const { hits } = game;
    step(game, FRAME);
    assert.ok(game.line.length >= 30 && !/(.)\1{3}/.test(game.line.map((id) => FIVE.indexOf(id)).join('')));
    assert.ok(Math.abs(game.slowest - Math.min(top, before + gain * (game.hits - hits))) < 0.001);
    assert.ok(game.speed <= top + 0.001);
    before = game.slowest;
  }
  assert.equal(game.phase, 'over');
  assert.equal(scoreOf(game), game.hits);
  assert.equal(fire(game, right(game)), false);
});

test('「ちょうせん」: 大人の速さで 1〜2 分で終わりが来て、早く押せる人ほど多く消せる', () => {
  const runs = [0.35, 0.5, 0.7, 1].map((think) => { const game = newEndless(); lookAndPress(game, think); return game; });
  for (const game of runs) assert.ok(game.phase === 'over' && game.time > 50 && game.time < 130, `${game.time} 秒`);
  for (let i = 1; i < runs.length; i++) assert.ok(runs[i - 1].hits > runs[i].hits * 1.1, runs.map((g) => g.hits).join('、'));
});

test('「ちょうせん」: 弾かれたときも速くなるので、でたらめな連打は、0.7 秒ごとに見て押す人に届かない', () => {
  const game = newEndless();
  fire(game, FIVE.find((id) => id !== game.line[0]));
  runUntil(game, 'miss');
  assert.ok(Math.abs(game.slowest - RULES.endless.speed - RULES.endless.gain) < 0.001);
  assert.equal(game.hits, 0);
  const average = (f) => Array.from({ length: 10 }, (_, i) => f(i)).reduce((a, b) => a + b, 0) / 10;
  const mash = average((i) => { const random = seeded(i + 50); const g = newEndless({ random: seeded(i) }); play(g, { think: 0.08, pick: () => FIVE[Math.floor(random() * 5)] }); return g.hits; });
  const look = average((i) => { const g = newEndless({ random: seeded(i) }); lookAndPress(g, 0.7); return g.hits; });
  assert.ok(look > mash * 1.2, `連打 ${mash}、見て押す ${look}`);
});

test('「ちょうせん」: 何も押さなければ、待つところで止まったまま', () => {
  const game = newEndless();
  for (let s = 0; s < 60; s += FRAME) step(game, FRAME);
  assert.equal(game.phase, 'play');
  assert.ok(Math.abs(game.head - LENGTH * RULES.wait) < 1);
});

test('「ちょうせん」: 始まりに走って出てこず、ゆっくりから、だんだん速くなる。1 匹目は 1 秒ほどで押せる', () => {
  const still = newEndless();
  for (let s = 0; s < 10; s += FRAME) { step(still, FRAME); assert.ok(flowSpeed(still) < RULES.endless.speed * 1.5); }
  for (const think of [0.35, 0.5, 0.7, 1]) {
    const game = newEndless();
    const speeds = [];
    let wait = 0;
    let first = 0;
    for (let s = 0; s < 10; s += FRAME) {
      if ((wait -= FRAME) <= 0 && game.head - game.shots.length * RULES.spacing > 18 && fire(game, right(game))) { wait = think; first ||= s; }
      step(game, FRAME);
      if (speeds.length < s / 2.5) speeds.push(flowSpeed(game));
    }
    assert.ok(first < 1, `1 匹目まで ${first.toFixed(1)} 秒`);
    assert.ok(speeds[0] < 30 && speeds[1] < 32 && speeds.at(-1) > speeds[1] * 1.2, `${think} 秒: ${speeds.map(Math.round).join('、')}`);
  }
});

test('pointAt: 区切りの間をつなぎ、両端からはみ出さない', () => {
  const points = [[0, 0], [10, 0], [10, 20]];
  assert.deepEqual(pointAt(points, 2, 1), [5, 0]);
  assert.deepEqual(pointAt(points, 2, 3), [10, 10]);
  assert.deepEqual(pointAt(points, 2, -5), [0, 0]);
  assert.deepEqual(pointAt(points, 2, 99), [10, 20]);
});

const PADS = [[320, 116], [320, 136], [375, 149], [393, 160], [393, 187], [412, 253], [463, 268], [640, 175], [640, 269], [300, 320]];

test('buttonLayout: 4 つまでは横 1 列、5 つからは 1 つおきに上へずらす。順番はいつも左から', () => {
  for (const [w, h] of PADS) {
    for (const n of [2, 3, 4, 5, 6]) {
      const { at, width, height, keyWidth } = buttonLayout(n, w, h), name = `${n} 個、${w}×${h}`;
      assert.equal(at.length, n, name);
      assert.ok(width > 0 && Math.abs(width / height - 30 / 37) < 1e-9, name);
      for (let i = 0; i < n; i++) {
        assert.ok(at[i].x - width / 2 >= 0 && at[i].x + width / 2 <= w && at[i].y - height / 2 >= 0 && at[i].y + height / 2 <= h, `${name}: はみ出さない`);
        assert.ok(at[i].x - keyWidth / 2 >= -1e-6 && at[i].x + keyWidth / 2 <= w + 1e-6, `${name}: 押せる範囲もはみ出さない`);
        if (i) assert.ok(at[i].x > at[i - 1].x, `${name}: 左から順`);
        if (n <= 4) assert.equal(at[i].y, h / 2, name);
        else if (i) assert.ok(i % 2 ? at[i].y < at[0].y : at[i].y === at[0].y, `${name}: 1 つおきに上`);
      }
    }
  }
});

test('buttonLayout: 互い違いのボタンは重ならず、2 段に分けて並べるより 2 割以上大きい', () => {
  for (const [w, h] of PADS.filter(([, h]) => h < 250)) {
    const { at, width, height } = buttonLayout(5, w, h), k = width / 30, name = `${w}×${h}`;
    for (let i = 0; i < 5; i++) for (let j = 0; j < i; j++) {
      const down = Math.max(0, Math.abs(at[i].y - at[j].y) - 6.5 * k);
      assert.ok(Math.hypot(at[i].x - at[j].x, down) >= 29.9 * k, `${name}: ${j} と ${i} の間があく`);
    }
    assert.ok(height >= 1.2 * Math.min(h / 2 - 6, ((w / 3 - 6) * 37) / 30), `${name}: 大きい ${height}`);
  }
});

test('pickButton: 絵の上なら必ずそのボタン、間なら近いほう、離れすぎたら押したことにしない', () => {
  for (const [w, h] of PADS) {
    for (const n of [2, 3, 4, 5]) {
      const plan = buttonLayout(n, w, h), k = plan.width / 30;
      plan.at.forEach(({ x, y }, i) => {
        assert.equal(pickButton(plan, x, y), i);
        for (let a = 0; a < 24; a++) for (const down of [0, 4.5]) {
          const px = x + Math.cos((a / 12) * Math.PI) * 13 * k, py = y + (Math.sin((a / 12) * Math.PI) * 13 + down) * k;
          assert.equal(pickButton(plan, px, py), i, `${n} 個、${w}×${h}、${i} 番の端 ${a}`);
        }
      });
    }
  }
  const row = buttonLayout(2, 640, 150);
  assert.equal(pickButton(row, 5, 75), -1);
  assert.equal(pickButton(row, row.at[0].x, 1), 0);
});

test('選べるもの: はじめの設定が選択肢の中にあり、「ちょうせん」だけが、色の数によらず一覧の全部を使う', () => {
  for (const [key, value] of Object.entries(DEFAULTS)) assert.ok(CHOICES[key].includes(value), key);
  assert.deepEqual(Object.keys(CHOICES), Object.keys(DEFAULTS));
  assert.deepEqual(CHOICES.kinds, [2, 3, 4]);
  for (const kinds of CHOICES.kinds) {
    for (const mode of ['thirty', 'sixty']) assert.deepEqual(castOf({ mode, kinds }), CHARACTERS.slice(0, kinds));
    assert.deepEqual(castOf({ mode: 'endless', kinds }), CHARACTERS);
  }
  assert.equal(CHARACTERS.length, 5);
});

test('はじめの設定: 何も選ばずに始めても、先頭がつぼまで来て終わることがない', () => {
  const game = createGame({ ids: castOf(DEFAULTS).map((c) => c.id), length: 862, level: DEFAULTS.speed });
  const types = new Set();
  for (let t = 0; t < 180; t += 0.05) {
    // 3 秒に 1 回だけ、先頭と同じ色を押す子
    if (game.line.length && Math.floor(t / 3) !== Math.floor((t - 0.05) / 3)) fire(game, game.line[0]);
    for (const e of step(game, 0.05)) types.add(e.type);
  }
  assert.ok(types.has('clear') && !types.has('over'), [...types].join(' '));
});

test('mergeSettings: あとのものを優先し、おかしな値は無視する', () => {
  assert.deepEqual(mergeSettings(), DEFAULTS);
  assert.deepEqual(mergeSettings(null, {}), DEFAULTS);
  assert.deepEqual(mergeSettings({ speed: 'slow', kinds: 2, count: 10, sound: 'off' }), { mode: 'thirty', speed: 'slow', kinds: 2, sound: 'off' }); // 前に保存した count は使わない。mode がなければ「30ぴき」
  assert.deepEqual(mergeSettings({ speed: 'slow', kinds: 2 }, { kinds: '4', mode: 'sixty' }), { mode: 'sixty', speed: 'slow', kinds: 4, sound: DEFAULTS.sound });
  assert.deepEqual(mergeSettings({ speed: 'toString', kinds: 99, sound: 'loud' }), DEFAULTS);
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

test('どの設定の組み合わせでも、1 秒に 1 匹押せばクリアできる', () => {
  for (const speed of CHOICES.speed) for (const kinds of CHOICES.kinds) {
    const game = newGame({ ids: CHARACTERS.slice(0, kinds).map((c) => c.id), speed: RULES.speeds[speed] });
    assert.equal(play(game, { think: 1, pick: right }).phase, 'clear', `${speed}・${kinds} 色`);
  }
});

// ここから、ユーザーと決めた手触りの数を守るテスト。RULES の数を使わずに、遊んだときの動きで確かめる
test('手触り: 違う色で弾かれても、0.4 秒待てば、どの遊び方でも次を飛ばせる', () => {
  for (const game of [...CHOICES.speed.map((level) => newGame({ level })), newSixty(), newEndless()]) {
    game.head = Math.max(game.head, 200);
    fire(game, game.ids.find((id) => id !== game.line[0]));
    runUntil(game, 'miss');
    let t = 0;
    for (; t < 3 && !fire(game, game.line[0]); t += FRAME) step(game, FRAME);
    assert.ok(t > 0.2 && t < 0.4, `${t.toFixed(2)} 秒`);
  }
});

// pick がいつも正しい色を押すとき、interval 秒ごとで、つぼに着かずに全部消せるか
const reaches = (level, interval) => {
  const game = newGame({ level });
  let wait = interval;
  for (let t = 0; t < 300; t += FRAME) {
    if ((wait -= FRAME) <= 0 && fire(game, right(game))) wait = interval;
    for (const e of step(game, FRAME)) if (['push', 'over', 'clear'].includes(e.type)) return e.type === 'clear';
  }
  return false;
};

test('手触り: 正しい色を、「ゆっくり」は 4 秒、「ふつう」は 2.4 秒、「はやい」は 1.6 秒ごとに押せば間に合う', () => {
  for (const [level, interval, late] of [['slow', 4, 4.7], ['normal', 2.4, 2.8], ['fast', 1.6, 1.9]]) {
    assert.ok(reaches(level, interval), `${level}: ${interval} 秒ごとで間に合わない（速すぎる）`);
    assert.ok(!reaches(level, late), `${level}: ${late} 秒ごとでも間に合う（遅すぎる）`);
  }
});

test('手触り: 「ちょうせん」は、0.35 秒ごとに押せる人でも、1 秒に 100 の速さで頭打ちになる', () => {
  const game = newEndless();
  let fastest = 0;
  play(game, { think: 0.35, pick: (g) => { fastest = Math.max(fastest, g.speed); return g.head - g.shots.length * RULES.spacing > 18 ? right(g) : null; } });
  assert.equal(game.phase, 'over');
  assert.ok(fastest > 97 && fastest < 101, `一番速いとき ${fastest.toFixed(1)}`);
});

test('手触り: 「ちょうせん」は、見えているキャラを続けて 8 匹押しても、全部飛ぶ', () => {
  const game = newEndless();
  game.head = 400;
  for (let i = 0; i < 8; i++) assert.ok(fire(game, right(game)), `${i + 1} 匹目`);
  runUntil(game, 'hit');
  assert.ok(game.line.length >= 30);
});
