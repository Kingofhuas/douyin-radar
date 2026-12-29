import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCsv, parseCsv, templateCsv } from '../lib/csv.mjs';

const now = Date.parse('2025-01-10T08:00:00.321Z');
const header = 'id,account,title,published,likes,observed,url\n';
const row = {
  id: '7461133333333333334', account: '小菜', title: '好吃, "快"\r\n又简单🍚',
  published: Date.parse('2025-01-09T01:00Z'), observed: now, likes: 0, url: '',
};

test('CSV reads BOM, long IDs, embedded CRLF, doubled quotes and Beijing time', () => {
  const csv = '\uFEFF视频ID,账号,标题,发布时间,点赞数\r\n\r\n7461133333333333334,小菜,"好吃, ""快""\r\n又简单🍚",2025-01-09 09:00,0';
  assert.deepEqual(parseCsv(csv, now), [row]);
  assert.deepEqual(parseCsv(formatCsv([row]), now), [row]);
});

test('CSV supports reordered headers, ISO offsets, epoch seconds and milliseconds', () => {
  const csv = `账号,ID,extra,标题,点赞数,published,observed,url
小菜,abc,test,饭,12,2025-01-09T09:00:00+08:00,2025-01-10T08:00:00.321Z,https://www.douyin.com/video/123
小菜,abc,test,饭,12,${row.published / 1000},${now},https://www.douyin.com/video/123`;
  const rows = parseCsv(csv, now);
  assert.deepEqual(rows[0], rows[1]);
  assert.equal(rows[0].published, row.published);
  assert.equal(rows[0].observed, now);
  assert.equal(rows[0].url, 'https://www.douyin.com/video/123');
});

test('CSV export protects spreadsheet users and restores original text on import', () => {
  for (const title of ['=1+1', '+cmd', '-cmd', '@cmd', "'hello", '＝test', '  =test', '\t=1']) {
    const sample = { ...row, title, account: '@demo' };
    const csv = formatCsv([sample]);
    assert.ok(csv.startsWith('\uFEFF视频ID,账号,标题,发布时间,点赞数,采集时间,视频链接\r\n'));
    assert.ok(csv.includes(`"'${row.id}","'@demo","'${title}"`));
    assert.deepEqual(parseCsv(csv, now), [sample]);
  }
});

test('CSV messages use actual line numbers including empty and multiline rows', () => {
  const prefix = header + '\n1,小菜,"做\n饭",2025-01-09 09:00,1,,\n';
  assert.throws(() => parseCsv(prefix + '2,小菜,饭,2025-01-09 09:00,1.2万', now), /第 5 行.*点赞数/);
  assert.throws(() => parseCsv(prefix + '2,小菜,"饭\n,', now), /第 5 行.*未闭合/);
  assert.throws(() => parseCsv(header + '1,小菜,"饭"abc,2025-01-09 09:00,1', now), /第 2 行.*右双引号/);
  assert.throws(() => parseCsv(header + '1,小菜,饭,2025-01-09 09:00,1,,,extra', now), /第 2 行.*列数/);
  assert.throws(() => parseCsv('标题,点赞数\n', now), /缺少表头.*视频ID/);
  assert.throws(() => parseCsv('id,视频ID\n', now), /重复/);
  assert.throws(() => parseCsv(header, now), /没有可导入/);
});

test('CSV rejects invalid identifiers, times and counts', () => {
  const make = ({ id = 'id', published = '2025-01-09 09:00', observed = '', likes = '0' }) =>
    parseCsv(header + [id, '小菜', '做饭', published, likes, observed].join(','), now);
  for (const id of ['', '7.67E+18', '1e19']) assert.throws(() => make({ id }), /视频ID/);
  for (const likes of ['', '12.5', '-1', '1万', 'Infinity', '1e4', '9007199254740992']) {
    assert.throws(() => make({ likes }), /点赞数/);
  }
  for (const published of ['2024-02-30 06:07', '2025-01-09 24:00', '2025-01-09', 'ABC']) {
    assert.throws(() => make({ published }), /发布时间/);
  }
  assert.throws(() => make({ observed: '2025-01-01 00:00' }), /早于/);
  assert.throws(() => make({ observed: String(now + 1) }), /晚于/);
});

test('CSV restricts links to Douyin HTTPS without credentials or nonstandard ports', () => {
  const make = url => parseCsv(header + `a,小菜,饭,${row.published},1,,${url}`, now);
  for (const url of ['javascript:alert(1)', 'https://notdouyin.com/', 'https://douyin.com.attacker.test/',
    'https://a@douyin.com/', 'http://douyin.com/', 'https://douyin.com:9000/']) {
    assert.throws(() => make(url), /HTTPS/);
  }
  assert.equal(make('https://v.douyin.com/foo/')[0].url, 'https://v.douyin.com/foo/');
});

test('CSV caps batches at 10000 records', () => {
  const sample = 'a,小菜,饭,2024-01-01 12:00,0\n';
  const full = header + sample.repeat(10_000);
  assert.equal(parseCsv(full, now).length, 10_000);
  assert.throws(() => parseCsv(full + sample, now), /第 10002 行.*10000/);
});

test('CSV template shows two readings of one video, 24 hours apart', () => {
  const rows = parseCsv(templateCsv(now), now);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, rows[1].id);
  assert.equal(rows[1].observed - rows[0].observed, 86_400_000);
  assert.ok(rows[0].likes < rows[1].likes);
});
