import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDemo } from '../lib/demo.mjs';
import { anglesFor, tagsFor, topicsFor } from '../public/ideas.mjs';

test('explicit tags take precedence and appear only once per video', () => {
  assert.deepEqual(tagsFor('海边拍照 ＃手机摄影#手机摄影！#Vlog #vlog #AI工具2'), ['手机摄影', 'Vlog', 'AI工具2']);
  assert.deepEqual(tagsFor('📷 #人像摄影，#街拍。'), ['人像摄影', '街拍']);
});

test('untagged titles use compact subjects and skip empty or generic text', () => {
  assert.deepEqual(tagsFor('普通人如何学会手机摄影？'), ['手机摄影']);
  assert.deepEqual(tagsFor('下班后，如何用 15 分钟做一顿晚餐？'), ['晚餐']);
  assert.deepEqual(tagsFor('用 AI 工具写简历'), ['AI', '简历']);
  assert.ok(tagsFor('睡前一个小技巧，轻松学会法语发音').includes('法语'));
  for (const title of ['', '😀 📷', '12345', '还不知道吗？', '原来是这样！']) {
    assert.deepEqual(tagsFor(title), []);
  }
});

test('topic growth sums measured changes, counts videos, and puts missing data last', () => {
  assert.deepEqual(topicsFor([
    { title: '#日常 #日常 #Vlog', delta: 10 },
    { title: '#vlog', delta: 5 },
    { title: '#日常 #日落', delta: -2 },
    { title: '#日常 #星空', delta: null },
    { title: '#美食', delta: 8 },
    { title: '#露营', delta: 0 },
  ]), [
    { tag: 'Vlog', count: 2, delta: 15 },
    { tag: '日常', count: 3, delta: 8 },
    { tag: '美食', count: 1, delta: 8 },
    { tag: '露营', count: 1, delta: 0 },
    { tag: '日落', count: 1, delta: -2 },
    { tag: '星空', count: 1, delta: null },
  ]);
  assert.deepEqual(topicsFor([]), []);
});

test('all demo titles get three concise, independent camera or story ideas', () => {
  const { videos } = makeDemo(Date.now());
  for (const { title } of videos) {
    const ideas = anglesFor(title);
    assert.equal(ideas.length, 3);
    assert.equal(new Set(ideas).size, 3);
    for (const line of ideas) {
      assert.ok([...line].length <= 58, line);
      assert.doesNotMatch(line, /undefined|\$|这件事/);
    }
  }
});

test('shooting ideas respond to the scene, not just the presence of a tag', () => {
  for (const [title, relevant] of [
    ['海边拍照 #人像摄影', /海边.*模特/],
    ['用手机拍夜景 #手机摄影', /夜景.*曝光/],
    ['自制可乐鸡翅 #美食', /可乐鸡翅.*食材/],
    ['小个子通勤穿搭', /通勤穿搭.*裤长/],
    ['Excel 办公技巧', /Excel.*任务/],
    ['面试时怎么开场', /面试.*两角/],
  ]) assert.match(anglesFor(title).join(' '), relevant);
  assert.equal(anglesFor('').length, 3);
});
