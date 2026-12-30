'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startProxy } = require('../server.js');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => {
    try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch (e) {}
    server.close(() => resolve());
  });
}

test('自接 API 本地代理：注入脚本、Cookie 罐、API 原样透传、POST 头与重定向', async (t) => {
  let upstreamOrigin = '';
  const upstream = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://mock.local');
    const json = (status, obj, extra) => {
      const body = Buffer.from(JSON.stringify(obj));
      res.writeHead(status, Object.assign({
        'content-type': 'application/json; charset=utf-8',
        'content-length': String(body.length)
      }, extra || {}));
      res.end(body);
    };

    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>mock-byoapi</title></head><body><div id="app">ok</div></body></html>');
      return;
    }
    if (url.pathname === '/login') {
      json(200, { ok: true }, { 'set-cookie': 'sid=byo-ok; Path=/; HttpOnly; Secure; SameSite=Lax' });
      return;
    }
    if (url.pathname === '/api/beans') {
      if (!String(req.headers.cookie || '').includes('sid=byo-ok')) {
        json(401, { error: 'Unauthorized' });
        return;
      }
      json(200, { balance: 12, permanentBalance: 12, promoBalance: 0 });
      return;
    }
    if (url.pathname === '/api/echo-post') {
      let raw = '';
      req.setEncoding('utf8');
      req.on('data', (c) => { raw += c; });
      req.on('end', () => json(200, {
        method: req.method,
        body: raw,
        cookie: req.headers.cookie || '',
        origin: req.headers.origin || '',
        referer: req.headers.referer || '',
        engine: req.headers['x-uu-engine-source'] || ''
      }));
      return;
    }
    if (url.pathname === '/redirect') {
      res.writeHead(302, { location: upstreamOrigin + '/after?x=1' });
      res.end();
      return;
    }
    json(404, { error: 'not found' });
  });

  const upstreamPort = await listen(upstream);
  upstreamOrigin = 'http://127.0.0.1:' + upstreamPort;
  const proxy = await startProxy({ port: 0, upstream: upstreamOrigin });
  t.after(async () => {
    await close(proxy.server);
    await close(upstream);
  });

  // HTML 注入在 <head> 开始处
  const home = await fetch(proxy.origin + '/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /<title>mock-byoapi<\/title>/);
  assert.match(html, /<script data-uu-byoapi="proxy"/);
  assert.match(html, /__UU_BYOAPI__/);
  assert.ok(html.indexOf('data-uu-byoapi') < html.indexOf('<title>mock-byoapi</title>'));

  // 未登录时 401 原样透传
  const before = await fetch(proxy.origin + '/api/beans');
  assert.equal(before.status, 401);
  assert.equal((await before.json()).error, 'Unauthorized');

  // 登录 Cookie 被代理的 Cookie 罐吸收，不下发浏览器
  const login = await fetch(proxy.origin + '/login');
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('set-cookie'), null);

  // API 数据原样透传（自接版不改写余额）
  const beans = await fetch(proxy.origin + '/api/beans');
  assert.equal(beans.status, 200);
  assert.equal(beans.headers.get('set-cookie'), null);
  const beanBody = await beans.json();
  assert.equal(beanBody.balance, 12);
  assert.equal(beanBody.permanentBalance, 12);

  // POST body / Cookie / Origin / Referer / 自接 header 正确转发
  const echoResp = await fetch(proxy.origin + '/api/echo-post', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-uu-engine-source': 'bring_own',
      origin: proxy.origin,
      referer: proxy.origin + '/game/x'
    },
    body: JSON.stringify({ bringOwnApiKey: 'sk-test', bringOwnModelId: 'deepseek-chat' })
  });
  assert.equal(echoResp.status, 200);
  const echo = await echoResp.json();
  assert.equal(echo.method, 'POST');
  assert.equal(echo.body, JSON.stringify({ bringOwnApiKey: 'sk-test', bringOwnModelId: 'deepseek-chat' }));
  assert.match(echo.cookie, /sid=byo-ok/);
  assert.equal(echo.origin, upstreamOrigin);
  assert.equal(echo.referer, upstreamOrigin + '/game/x');
  assert.equal(echo.engine, 'bring_own');

  // 上游绝对重定向改写成本地代理地址
  const redirect = await fetch(proxy.origin + '/redirect', { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), proxy.origin + '/after?x=1');
});
