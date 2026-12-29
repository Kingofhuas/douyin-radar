import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../lib/store.mjs';
import { HOUR, summarize } from '../lib/trends.mjs';
import { Collector } from '../lib/collector.mjs';

const now = Date.UTC(2026, 3, 15, 12);
const at = hoursAgo => now - hoursAgo * HOUR;
const row = (id, hoursAgo, likes) => ({
  id, account: '小夏摄影', title: '光线不足时怎么拍？', published: at(120),
  observed: at(hoursAgo), likes, url: '',
});

function database(t) {
  const store = new Store(':memory:', now);
  t.after(() => store.close());
  return store;
}

test('重复快照幂等，同一时刻可修正赞数，补录历史不覆盖最新标题及来源', t => {
  const store = database(t);
  const latest = { ...row('v', 0, 75), url: 'https://www.douyin.com/video/123' };
  const first = { ...row('v', 2, 55), title: '原题' };
  assert.deepEqual(store.write([latest], 'author'), { rows: 1, videos: 1, changed: 1 });
  assert.deepEqual(store.write([first, latest, first]), { rows: 3, videos: 1, changed: 1 });
  assert.equal(store.write([first, latest]).changed, 0);
  assert.equal(store.write([row('v', 0, 70)]).changed, 1);
  const [v] = store.list(0).videos;
  assert.deepEqual(v.series, [[at(2), 55], [now, 70]]);
  assert.equal(v.title, latest.title);
  assert.equal(v.url, latest.url);
  assert.equal(v.source, 'author');
  assert.deepEqual([...store.records('local')].map(s => s.likes), [55, 70]);
});

test('单条记录冲突时整体回滚，包括同批新增作品和元数据变更', t => {
  const store = database(t);
  store.write([row('v', 12, 1)]);
  const before = store.list(0);
  const conflict = { ...row('v', 0, 6), title: '新标题', published: at(6) };
  assert.throws(() => store.write([row('new', 1, 2), conflict]), /发布时间/);
  assert.deepEqual(store.list(0), before);
  assert.throws(() => store.write([row('new', 1, 2), row('v', 0, -1)]), /CHECK/);
  assert.deepEqual(store.list(0), before);
  assert.equal(store.write([row('v', 0, 6)]).changed, 1);
});

test('演示与本地数据、收藏和笔记互相隔离，即使视频 ID 重复', t => {
  const store = database(t);
  assert.deepEqual(store.list(0), { last: null, videos: [] });
  const demo = store.board('demo', 24);
  const { id } = demo.videos[0];
  store.save('demo', id, true, '演示笔记');
  assert.throws(() => store.save('local', id, true, ''), /不存在/);
  store.write([row(id, 0, 10)]);
  const get = space => store.board(space, 24).videos.find(v => v.id === id);
  assert.equal(get('local').saved, false);
  store.save('local', id, true, '初稿');
  const created = get('local').created;
  store.save('local', id, true, '终稿');
  assert.equal(get('local').note, '终稿');
  assert.equal(get('local').created, created);
  store.save('demo', id, false, '');
  assert.equal(get('local').saved, true);
  assert.deepEqual(store.board('demo', 24), demo);
  assert.equal([...store.records('local')].length, 1);
});

test('按最新采集时刻统一划窗，排除窗口外数据，区分首次、零基数、零增长及回落', t => {
  const store = database(t);
  store.write([
    row('old', 30, 6), row('old', 25, 8),
    row('single', 25, 10), row('single', 3, 20),
    row('zero', 24, 0), row('zero', 22, 5), row('zero', 0, 18),
    row('down', 4, 40), row('down', 1, 30),
    row('flat', 8, 15), row('flat', 0, 15),
  ]);
  const board = store.board('local', 24);
  assert.equal(board.from, at(24));
  assert.equal(board.measured, 3);
  const byId = Object.fromEntries(board.videos.map(v => [v.id, [v.samples, v.delta, v.rate]]));
  assert.deepEqual(byId, {
    old: [0, null, null], single: [1, null, null], zero: [3, 18, null],
    down: [2, -10, -0.25], flat: [2, 0, 0],
  });
  assert.deepEqual(board.timeline[2], [at(22), 5]);
  assert.deepEqual(board.timeline.at(-1), [now, 8]);
  assert.deepEqual(store.board('local', 1).timeline, []);
  const all = store.board('local', 0);
  assert.equal(all.from, at(30));
  assert.equal(all.measured, 5);
  assert.deepEqual(all.timeline.at(-1), [now, 20]);
  assert.throws(() => store.board('local', 3), /统计时段/);
});

test('图线下采样保留首尾，增量及统计分桶使用原始快照', () => {
  const series = Array.from({ length: 241 }, (_, i) => [at(24) + i * 360_000, 5 + i]);
  const { videos: [v], timeline } = summarize({ last: now, videos: [{ series }] }, 24);
  assert.equal(v.series.length, 120);
  assert.equal(v.samples, 241);
  assert.deepEqual(v.baseline, series[0]);
  assert.deepEqual(v.series.at(-1), series.at(-1));
  assert.equal(v.delta, 240);
  assert.deepEqual(timeline.map(p => p[1]), Array.from({ length: 25 }, (_, i) => i * 10));
});

test('按账号独立同步，跳过暂停账号，失败不重试且不影响后续账号', async t => {
  const store = database(t);
  for (const sec of ['ok', 'paused', 'empty', 'bad']) store.track(sec, sec);
  assert.throws(() => store.track('ok', '重复'), /已在/);
  store.update('paused', 'pause');
  const calls = [];
  const collector = new Collector(store, ' token ', async (sec, token) => {
    calls.push([sec, token]);
    if (sec === 'bad') throw new Error('模拟上游错误');
    return sec === 'empty' ? [] : [row('v', 1, 88)];
  });
  assert.deepEqual(await collector.run(), { successful: 2, failed: 1, posts: 1 });
  assert.deepEqual(calls, [['bad', 'token'], ['empty', 'token'], ['ok', 'token']]);
  const account = Object.fromEntries(store.trackers().map(a => [a.sec, a]));
  assert.equal(account.bad.failed, 1);
  assert.equal(account.bad.message, '模拟上游错误');
  assert.equal(account.paused.lastRun, null);
  assert.equal(account.ok.label, '小夏摄影');
  assert.equal(account.ok.count, 1);
  store.update('ok', 'remove');
  assert.equal(store.list(0).videos.length, 1);
});

test('同步互斥，未配置密钥或无启用账号时禁止启动', async t => {
  const store = database(t);
  const { promise, resolve } = Promise.withResolvers();
  let calls = 0;
  const collector = new Collector(store, 'token', () => { calls++; return promise; });
  await assert.rejects(collector.run(), /账号/);
  store.track('ok', '测试');
  assert.throws(() => new Collector(store).schedule(60), /密钥/);
  assert.throws(() => collector.schedule(1), /频率/);
  const pending = collector.run();
  assert.equal(collector.status().running, true);
  await assert.rejects(collector.run(), /尚未完成/);
  assert.throws(() => collector.schedule(30), /尚未完成/);
  resolve([]);
  await pending;
  assert.equal(collector.status().running, false);
  assert.equal(calls, 1);
});

test('定时任务不立即扣费，成功后重新排期，全部失败自动停止', async t => {
  const store = database(t);
  store.track('ok', '测试');
  let calls = 0;
  const collector = new Collector(store, 'token', async () => {
    if (++calls === 2) throw new Error('模拟故障');
    return [row('v', 1, 7)];
  });
  // 控制定时器，直接等待异步回调结束，无需真实等待或访问外部服务。
  let timer;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (run, delay) => timer = { run, delay, unref() {} });
  t.mock.method(globalThis, 'clearTimeout', value => { if (timer === value) timer = null; });
  collector.schedule(30);
  assert.equal(calls, 0);
  assert.equal(timer.delay, HOUR / 2);
  assert.equal(collector.status().next, now + HOUR / 2);
  const first = timer;
  await first.run();
  assert.equal(calls, 1);
  assert.ok(timer && timer !== first);
  await timer.run();
  assert.equal(calls, 2);
  assert.equal(timer, null);
  assert.deepEqual(collector.status(), { configured: true, running: false, minutes: 0, next: null });
  collector.schedule(60);
  collector.schedule(0);
  assert.equal(timer, null);
});
