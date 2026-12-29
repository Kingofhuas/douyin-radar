import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createApp } from '../server.mjs';
import { launch } from '../lib/launch.mjs';

const host = '127.0.0.1';

async function listen(server) {
  server.listen(0, host);
  await once(server, 'listening');
  return server.address().port;
}

async function freePort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise(resolve => probe.close(resolve));
  return port;
}

function managed(t, server = createApp()) {
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  });
  return server;
}

test('首次启动在榜单可用后打开指定地址，重复启动只打开已运行的工作台', async t => {
  const port = await freePort();
  const first = managed(t);
  const second = managed(t);
  const opened = [];
  const openBrowser = async address => {
    const url = new URL(address);
    assert.equal(url.href, 'http://' + host + ':' + port + '/');
    assert.equal(first.listening, true);
    const response = await fetch(url, { redirect: 'error' });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<title>选题雷达/);
    opened.push(url.href);
  };
  await launch(first, { port, openBrowser });
  assert.equal(opened.length, 1);
  await launch(second, { port, openBrowser });
  assert.equal(opened.length, 2);
  assert.equal(second.listening, false);
  assert.equal(first.listening, true);
});

test('端口被其他程序占用时拒绝启动，不打开该程序的页面', async t => {
  const occupied = managed(t, createServer((req, res) => res.end('Other app')));
  const port = await listen(occupied);
  let opened = false;
  const openBrowser = async () => { opened = true; };
  await assert.rejects(launch(managed(t), { port, openBrowser }), { code: 'EADDRINUSE' });
  assert.equal(opened, false);
  assert.equal(occupied.listening, true);
});

test('未提供浏览器回调时仅启动本地服务', async t => {
  const server = managed(t);
  const port = await freePort();
  await launch(server, { port });
  assert.equal(server.address().address, host);
  assert.equal(server.address().port, port);
});
