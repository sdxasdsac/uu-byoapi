#!/usr/bin/env node
'use strict';

/**
 * UU模拟器 · 自接 API 本地代理版
 *
 *   node server.js
 * 然后打开 http://127.0.0.1:8788 登录。
 *
 * 代理只做三件事：注入自接 API 用户脚本、内存 Cookie 罐、改写 Origin/Referer/重定向。
 * 生成请求与自接网关调用全部原样转发到 uu.yonsai.cn。
 */

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const core = require('./uu-byoapi.user.js');

const DEFAULT_UPSTREAM = 'https://uu.yonsai.cn';
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade'
]);

const USERSCRIPT_SOURCE = fs.readFileSync(path.join(__dirname, 'uu-byoapi.user.js'), 'utf8');
const INLINE_SCRIPT = USERSCRIPT_SOURCE.replace(/<\/script/gi, '<\\/script');
const INJECT_TAG =
  '<script data-uu-byoapi="proxy" data-version="' + core.version + '">' +
  INLINE_SCRIPT +
  '</script>';

function injectIntoHtml(html) {
  const text = String(html);
  const head = /<head[^>]*>/i.exec(text);
  if (head) {
    const pos = head.index + head[0].length;
    return text.slice(0, pos) + INJECT_TAG + text.slice(pos);
  }
  return INJECT_TAG + text;
}

function createCookieJar() {
  const store = new Map();
  return {
    header() {
      const parts = [];
      for (const [name, value] of store.entries()) parts.push(name + '=' + value);
      return parts.join('; ');
    },
    absorb(setCookie) {
      const list = Array.isArray(setCookie) ? setCookie : (setCookie ? [setCookie] : []);
      for (const line of list) {
        const parts = String(line).split(';');
        const nv = parts[0];
        const eq = nv.indexOf('=');
        if (eq <= 0) continue;
        const name = nv.slice(0, eq).trim();
        const value = nv.slice(eq + 1).trim();
        let maxAge = null;
        let expires = null;
        for (let i = 1; i < parts.length; i++) {
          const attr = parts[i].trim();
          const lower = attr.toLowerCase();
          if (lower.indexOf('max-age=') === 0) maxAge = Number(attr.slice(8).trim());
          else if (lower.indexOf('expires=') === 0) expires = Date.parse(attr.slice(8).trim());
        }
        const expired =
          (maxAge !== null && Number.isFinite(maxAge) && maxAge <= 0) ||
          (expires !== null && Number.isFinite(expires) && expires <= Date.now()) ||
          value === '';
        if (expired) store.delete(name);
        else store.set(name, value);
      }
    }
  };
}

function createProxyServer(options) {
  options = options || {};
  const upstream = new URL(options.upstream || process.env.UU_UPSTREAM || DEFAULT_UPSTREAM);
  const transport = upstream.protocol === 'https:' ? https : http;
  const jar = createCookieJar();
  const injectScript = options.inject !== false;

  return http.createServer(function (req, res) {
    const localOrigin = options.localOrigin || ('http://' + (req.headers.host || '127.0.0.1'));
    const headers = {};
    const incoming = req.headers;
    for (const key of Object.keys(incoming)) {
      const lk = key.toLowerCase();
      if (HOP_BY_HOP.has(lk) || lk === 'host' || lk === 'cookie' || lk === 'accept-encoding') continue;
      let value = incoming[key];
      if (lk === 'origin') {
        value = upstream.origin;
      } else if (lk === 'referer') {
        try {
          const ref = new URL(value);
          value = upstream.origin + ref.pathname + ref.search;
        } catch (e) {
          value = upstream.origin + '/';
        }
      }
      headers[lk] = value;
    }
    headers.host = upstream.host;
    headers['accept-encoding'] = 'identity';
    const cookieHeader = jar.header();
    if (cookieHeader) headers.cookie = cookieHeader;

    const upstreamPath = (upstream.pathname === '/' ? '' : upstream.pathname.replace(/\/$/, '')) + req.url;
    const upReq = transport.request({
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstream.port || (upstream.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: upstreamPath,
      headers: headers
    });

    upReq.on('error', function (err) {
      if (!res.headersSent) {
        const body = Buffer.from(JSON.stringify({
          error: 'UU自接API代理无法连接上游',
          detail: err && (err.code || err.message)
        }));
        res.writeHead(502, {
          'content-type': 'application/json; charset=utf-8',
          'content-length': String(body.length)
        });
        res.end(body);
      } else {
        try { res.destroy(); } catch (e) {}
      }
    });

    upReq.on('response', function (upRes) {
      try {
        if (upRes.headers['set-cookie']) jar.absorb(upRes.headers['set-cookie']);
      } catch (e) {}

      const status = upRes.statusCode || 502;
      const ct = String(upRes.headers['content-type'] || '').toLowerCase();
      const wantsHtml = injectScript && req.method !== 'HEAD' && status === 200 && ct.indexOf('text/html') >= 0;

      const outHeaders = {};
      for (const key of Object.keys(upRes.headers)) {
        const lk = key.toLowerCase();
        if (HOP_BY_HOP.has(lk) || lk === 'set-cookie') continue;
        if (lk === 'content-security-policy' || lk === 'content-security-policy-report-only') continue;
        let value = upRes.headers[key];
        if (lk === 'location' && typeof value === 'string' && value.indexOf(upstream.origin) === 0) {
          value = localOrigin + value.slice(upstream.origin.length);
        }
        outHeaders[lk] = value;
      }

      if (!wantsHtml) {
        res.writeHead(status, outHeaders);
        upRes.pipe(res);
        return;
      }

      const chunks = [];
      upRes.on('data', function (chunk) { chunks.push(chunk); });
      upRes.on('error', function () { try { res.destroy(); } catch (e) {} });
      upRes.on('end', function () {
        const raw = Buffer.concat(chunks);
        let text = raw.toString('utf8');
        try { text = injectIntoHtml(text); } catch (e) {}
        const out = Buffer.from(text, 'utf8');
        const finalHeaders = Object.assign({}, outHeaders);
        delete finalHeaders['content-encoding'];
        delete finalHeaders['content-length'];
        delete finalHeaders['etag'];
        finalHeaders['content-length'] = String(out.length);
        res.writeHead(status, finalHeaders);
        res.end(out);
      });
    });

    req.on('error', function () { try { upReq.destroy(); } catch (e) {} });
    req.pipe(upReq);
  });
}

function startProxy(options) {
  options = options || {};
  return new Promise(function (resolve, reject) {
    const host = options.host || process.env.HOST || '127.0.0.1';
    const port = options.port !== undefined ? options.port : Number(process.env.PORT || 8788);
    const server = createProxyServer(Object.assign({}, options, { host: host, port: port }));
    server.once('error', reject);
    server.listen(port, host, function () {
      const address = server.address();
      resolve({ server: server, host: host, port: address.port, origin: 'http://' + host + ':' + address.port });
    });
  });
}

if (require.main === module) {
  startProxy().then(function (info) {
    console.log('UU模拟器 · 自接 API 本地代理版已启动: ' + info.origin);
    console.log('用浏览器打开上面的地址并登录，左下角会出现「自接 API」徽标，点它填写自己的 API Key。');
    console.log('保持本窗口运行，按 Ctrl+C 停止。');
  }).catch(function (err) {
    console.error('启动失败: ' + (err && err.message ? err.message : err));
    process.exitCode = 1;
  });
}

module.exports = {
  createProxyServer: createProxyServer,
  startProxy: startProxy,
  injectIntoHtml: injectIntoHtml,
  createCookieJar: createCookieJar
};
