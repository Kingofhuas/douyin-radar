import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchPosts, parseAccount } from '../lib/tikhub.mjs';

const account = 'MS4wLjABAAExample___Demo-123';
const token = 'fake-offline-key';
const now = 1_800_000_000_000;
const post = {
  aweme_id: '7499999999999999999',
  desc: '  一盏灯怎么拍夜景？  ',
  author: { nickname: '小夏摄影', sec_uid: account },
  create_time: 1_799_999_000,
  statistics: { digg_count: '2371' },
};
const envelope = rows => ({ code: 200, data: { status_code: 0, aweme_list: rows, has_more: 1 } });
const mock = body => fetchPosts(account, token, { now, fetchImpl: async () => Response.json(body) });

test('解析抖音主页链接及 sec_user_id，拒绝短链、其他网站及无效 ID', () => {
  assert.equal(parseAccount('  ' + account + '  '), account);
  assert.equal(parseAccount('https://www.douyin.com/user/' + account + '/?from=web#top'), account);
  assert.throws(() => parseAccount('https://v.douyin.com/abcd/'), /短链/);
  for (const prefix of ['https://www.douyin.com.evil.com/user/', 'https://www.douyin.com/video/',
    'https://user@www.douyin.com/user/', 'ftp://www.douyin.com/user/']) {
    assert.throws(() => parseAccount(prefix + account), /主页链接/);
  }
  for (const raw of [null, 123, 'MS4w', '1234567890', account + '/abc', account + '&x=1']) {
    assert.throws(() => parseAccount(raw), /sec_user_id/);
  }
});

test('单次请求最新作品，密钥只进入请求头，完整保存 19 位数值 ID', async () => {
  const calls = [];
  const body = JSON.stringify(envelope([post])).replace(JSON.stringify(post.aweme_id), post.aweme_id);
  const rows = await fetchPosts(account, token, { now, fetchImpl: async (url, options) => {
    calls.push({ url: new URL(url), options });
    return new Response(body);
  } });
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url.origin + url.pathname, 'https://api.tikhub.io/api/v1/douyin/app/v3/fetch_user_post_videos');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    sec_user_id: account, max_cursor: '0', count: '20', sort_type: '0', channel: 'normal',
  });
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Authorization, 'Bearer ' + token);
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(rows, [{
    id: post.aweme_id, account: '小夏摄影', title: post.desc.trim(), published: post.create_time * 1000,
    likes: 2371, observed: now, url: 'https://www.douyin.com/video/' + post.aweme_id,
  }]);
});

test('过滤错误、重复、跨账号和缺失数据，零赞有效，保留空标题作品', async () => {
  const rows = await mock(envelope([
    null, { ...post, statistics: {} }, { ...post, statistics: { digg_count: -2 } },
    { ...post, author: { sec_uid: 'other' } }, { ...post, create_time: now / 1000 + 1 },
    { ...post, desc: '', statistics: { digg_count: 0 } }, post,
  ]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].likes, 0);
  assert.equal(rows[0].title, '无标题作品');
  assert.deepEqual(await mock(envelope([])), []);
  for (const digg_count of [null, false, '', '1.2', '12万', -1, 2 ** 53]) {
    await assert.rejects(mock(envelope([{ ...post, statistics: { digg_count } }])), /点赞数/);
  }
});

test('拒绝异常返回，不将服务错误当作空列表', async () => {
  await assert.rejects(mock({ code: 200, data: null }), /作品列表/);
  await assert.rejects(mock({ code: 200, data: { status_code: 1, aweme_list: [] } }), /可见性/);
  await assert.rejects(mock({ code: 429, message: token }), /请求过于频繁/);
  await assert.rejects(fetchPosts(account, token, { fetchImpl: async () => new Response(token) }), /JSON/);
});

test('密钥无效时不发请求，认证失败或超时不重试，不泄漏上游消息', async () => {
  let count = 0;
  const fetchImpl = async () => { count++; return new Response(token, { status: 401 }); };
  await assert.rejects(fetchPosts(account, ' ', { fetchImpl }), /密钥/);
  await assert.rejects(fetchPosts('123', token, { fetchImpl }), /主页链接/);
  assert.equal(count, 0);
  await assert.rejects(fetchPosts(account, token, { fetchImpl }), /鉴权失败/);
  assert.equal(count, 1);
  for (const name of ['TimeoutError', 'TypeError']) {
    await assert.rejects(fetchPosts(account, token, { fetchImpl: async () => {
      count++;
      throw new DOMException(token, name);
    } }), error => !error.message.includes(token) && error.message.includes(name === 'TimeoutError' ? '超时' : '网络'));
  }
  assert.equal(count, 3);
});
