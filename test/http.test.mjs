import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { createApp } from '../server.mjs';
import { parseCsv } from '../lib/csv.mjs';
import { fetchPosts } from '../lib/tikhub.mjs';

const secret = 'offline-test-token-do-not-return';
const sec = 'MS4wLjABAAExample___Demo-123';
const local = '/api/board?space=local';

// Never request an external service, even if a test accidentally starts a sync.
async function start(t, fetcher = async () => { throw new Error('离线测试'); }) {
  const server = createApp({ filename: ':memory:', fetcher });
  const host = '127.0.0.1';
  server.listen(0, host);
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const { port } = server.address();
  const origin = 'http://' + host + ':' + port;

  async function call(path, body, expected = 200, headers = {}) {
    const method = body === undefined ? 'GET' : 'POST';
    const defaults = method === 'GET' ? {} : { origin, 'x-radar': '1', 'content-type': 'application/json' };
    const merged = { ...defaults, ...headers };
    if (merged['x-radar'] === null) delete merged['x-radar'];
    const req = request({ host, port, path, method, headers: merged });
    const waiting = once(req, 'response');
    req.end(JSON.stringify(body));
    const [res] = await waiting;
    res.setEncoding('utf8');
    let text = '';
    for await (const chunk of res) text += chunk;
    assert.equal(res.statusCode, expected, method + ' ' + path);
    assert.equal(text.includes(secret) || JSON.stringify(res.headers).includes(secret), false);
    assert.equal(res.headers['cache-control'], 'no-store');
    const type = res.headers['content-type'];
    if (type.startsWith('text/csv')) assert.match(res.headers['content-disposition'], /^attachment; .*\.csv"/);
    return type.startsWith('application/json') ? JSON.parse(text) : text;
  }
  return call;
}

test('工作台默认展示演示数据，本地榜单为空，只提供指定静态资源', async t => {
  const call = await start(t);
  await call('/api/token', { token: secret });
  assert.match(await call('/'), /<html/i);
  const demo = await call('/api/board');
  assert.equal(demo.space, 'demo');
  assert.ok(demo.videos.length && demo.measured);
  const board = await call(local);
  assert.equal(board.space, 'local');
  assert.equal(board.last, null);
  assert.deepEqual(board.videos, []);
  assert.equal(board.sync.configured, true);
  await call(local + '&hours=12', undefined, 400);
  await call('/api/board?space=unknown', undefined, 400);
  for (const path of ['/.env', '/.env.example', '/server.mjs', '/lib/tikhub.mjs',
    '/data/radar.sqlite', '/public/../.env', '/%2e%2e/.env', '/api/token']) {
    await call(path, undefined, 404);
  }
});

test('跨站、伪造主机、缺少自定义头或错误媒体类型均不能修改数据', async t => {
  const call = await start(t);
  const body = { token: secret };
  for (const headers of [{ origin: 'https://example.org' }, { 'sec-fetch-site': 'cross-site' },
    { 'content-type': 'text/plain' }, { 'x-radar': null }, { host: 'example.org' }]) {
    await call('/api/token', body, 403, headers);
  }
  await call('/api/board', undefined, 403, { host: 'localhost:1' });
  assert.equal((await call(local)).sync.configured, false);
});

test('CSV 模板可导入、收藏、导出、重新导入，笔记保留在本地', async t => {
  const call = await start(t);
  const csv = await call('/api/template');
  const [first, last] = parseCsv(csv);
  assert.deepEqual(await call('/api/import', { csv }), { changed: 2, rows: 2, videos: 1 });
  const note = '拍一期复盘';
  await call('/api/save', { space: 'local', id: first.id, saved: true, note });
  const [v] = (await call(local)).videos;
  assert.equal(v.saved, true);
  assert.equal(v.note, note);
  assert.equal(v.delta, last.likes - first.likes);
  assert.equal((await call(local + '&hours=1')).videos[0].delta, null);
  const exported = await call('/api/export?space=local');
  assert.deepEqual(parseCsv(exported), [first, last]);
  assert.equal(exported.includes(note), false);
  assert.equal((await call('/api/import', { csv: exported })).changed, 0);
  await call('/api/save', { space: 'local', id: first.id, saved: false, note: '' });
  assert.equal((await call(local)).videos[0].saved, false);
});

test('同步和定时采集均需确认账号数，服务端保留密钥，失败响应不泄漏密钥', async t => {
  let requests = 0;
  const call = await start(t, (id, token) => fetchPosts(id, token, { fetchImpl: async (url, options) => {
    requests++;
    assert.equal(options.headers.Authorization, 'Bearer ' + secret);
    assert.equal(new URL(url).searchParams.get('sec_user_id'), sec);
    if (requests > 1) return Response.json({ code: 401, message: secret });
    return Response.json({ code: 200, data: { aweme_list: [{
      aweme_id: '7499999999999999999', author: { nickname: '离线摄影' },
      desc: '手机摄影', create_time: 1700000000, statistics: { digg_count: 99 },
    }] } });
  } }));
  await call('/api/token', { token: secret });
  await call('/api/track', { profile: 'https://www.douyin.com/user/' + sec });
  for (const endpoint of ['/api/sync', '/api/schedule']) {
    await call(endpoint, { minutes: 30, count: 1 }, 400);
    await call(endpoint, { minutes: 30, count: 2, confirmed: true }, 400);
  }
  const confirmed = { confirmed: true, count: 1 };
  await call('/api/schedule', { ...confirmed, minutes: 30 });
  assert.equal((await call(local)).sync.minutes, 30);
  assert.equal(requests, 0);
  await call('/api/schedule', { minutes: 0 });
  assert.deepEqual(await call('/api/sync', confirmed), { successful: 1, failed: 0, posts: 1 });
  const board = await call(local);
  assert.equal(board.videos[0].likes, 99);
  assert.equal(board.trackers[0].label, '离线摄影');
  assert.deepEqual((await call('/api/board')).trackers, []);
  assert.deepEqual(await call('/api/sync', confirmed), { successful: 0, failed: 1, posts: 0 });
  assert.match((await call(local)).trackers[0].message, /鉴权/);
  await call('/api/tracker', { sec, action: 'pause' });
  await call('/api/sync', confirmed, 400);
  assert.equal(requests, 2);
});
