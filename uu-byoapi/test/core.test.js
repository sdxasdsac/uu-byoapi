'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../uu-byoapi.user.js');

test('normalizeConfig：校验必填项与上限', () => {
  assert.deepEqual(core.normalizeConfig({ apiKey: ' sk-a ', modelId: ' m1 ', baseUrl: ' https://x.test/v1/ ' }), {
    enabled: true, apiKey: 'sk-a', baseUrl: 'https://x.test/v1', modelId: 'm1'
  });
  assert.equal(core.normalizeConfig({ enabled: true, apiKey: '', modelId: 'm' }).enabled, false);
  assert.equal(core.normalizeConfig({ enabled: true, apiKey: 'k', modelId: '' }).enabled, false);
  assert.equal(core.normalizeConfig({ enabled: false, apiKey: 'k', modelId: 'm' }).enabled, false);
  assert.equal(core.normalizeConfig({ enabled: false, apiKey: 'k', modelId: 'm' }).apiKey, 'k');
  assert.equal(core.normalizeConfig({ apiKey: 'x'.repeat(3000), modelId: 'm' }).apiKey.length, 2048);
  assert.equal(core.normalizeConfig({ apiKey: 'k', modelId: 'm', baseUrl: 'b'.repeat(600) }).baseUrl.length, 512);
  assert.ok(core.normalizeConfig(null).enabled === false);
});

test('applyConfigToSettings：启用时写入官方 bring_own 字段，停用时恢复平台并清除密钥字段', () => {
  const cfg = { enabled: true, apiKey: 'sk-1', baseUrl: 'https://api.deepseek.com', modelId: 'deepseek-chat' };
  const on = core.applyConfigToSettings({ themeId: 'forest', aiEngineSource: 'platform' }, cfg);
  assert.equal(on.aiEngineSource, 'bring_own');
  assert.equal(on.bringOwnApiKey, 'sk-1');
  assert.equal(on.bringOwnApiBaseUrl, 'https://api.deepseek.com');
  assert.equal(on.bringOwnModelId, 'deepseek-chat');
  assert.equal(on.themeId, 'forest');

  const blankBase = core.applyConfigToSettings({ bringOwnApiBaseUrl: 'https://old.example' }, cfg);
  const noBase = core.applyConfigToSettings({ bringOwnApiBaseUrl: 'https://old.example', bringOwnApiKey: 'old', bringOwnModelId: 'old', themeId: 'x' },
    Object.assign({}, cfg, { baseUrl: '' }));
  assert.equal('bringOwnApiBaseUrl' in noBase, false);
  assert.equal(noBase.themeId, 'x');
  assert.equal(blankBase.bringOwnApiBaseUrl, 'https://api.deepseek.com');

  const off = core.applyConfigToSettings(on, { enabled: false, apiKey: 'sk-1', baseUrl: '', modelId: 'deepseek-chat' });
  assert.equal(off.aiEngineSource, 'platform');
  assert.equal('bringOwnApiKey' in off, false);
  assert.equal('bringOwnModelId' in off, false);
  assert.equal('bringOwnApiBaseUrl' in off, false);
  assert.equal(off.themeId, 'forest');
});

test('extractConfigFromSettings：能识别官方已配置好的自接设置', () => {
  const cfg = core.extractConfigFromSettings({
    aiEngineSource: 'bring_own',
    bringOwnApiKey: ' sk-official ',
    bringOwnApiBaseUrl: 'https://api.deepseek.com/',
    bringOwnModelId: 'deepseek-chat'
  });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.apiKey, 'sk-official');
  assert.equal(cfg.baseUrl, 'https://api.deepseek.com');
  assert.equal(cfg.modelId, 'deepseek-chat');
  assert.equal(core.extractConfigFromSettings({ aiEngineSource: 'platform', bringOwnApiKey: 'k', bringOwnModelId: 'm' }), null);
  assert.equal(core.extractConfigFromSettings({ aiEngineSource: 'bring_own', bringOwnApiKey: '', bringOwnModelId: 'm' }), null);
});

test('hasNonEmptyBringOwnKey：准确识别请求体中的密钥字段', () => {
  assert.equal(core.hasNonEmptyBringOwnKey(JSON.stringify({ bringOwnApiKey: 'sk-abc', bringOwnModelId: 'm' })), true);
  assert.equal(core.hasNonEmptyBringOwnKey(JSON.stringify({ bringOwnApiKey: '' })), false);
  assert.equal(core.hasNonEmptyBringOwnKey(JSON.stringify({ bringOwnApiKey: '   ' })), false);
  assert.equal(core.hasNonEmptyBringOwnKey(JSON.stringify({ bringOwnModelId: 'm' })), false);
  assert.equal(core.hasNonEmptyBringOwnKey('{"other":"bringOwnApiKey"}'), false);
  assert.equal(core.hasNonEmptyBringOwnKey(null), false);
});

test('normalizeModels / formatMoney', () => {
  assert.deepEqual(core.normalizeModels(['a', 'b', 'a', { id: 'c' }, { name: 'd' }, '', null]), ['a', 'b', 'c', 'd']);
  assert.deepEqual(core.normalizeModels('not-array'), []);
  assert.equal(core.formatMoney(12.5, 'USD'), '$12.50');
  assert.equal(core.formatMoney(3, 'CNY'), '¥3.00');
  assert.equal(core.formatMoney(null, 'USD'), '—');
  assert.equal(core.formatMoney(1.2, 'EUR'), '1.20 EUR');
});

function createWin(seed) {
  class FakeStorage {
    constructor() { this.map = new Map(); }
    getItem(k) { k = String(k); return this.map.has(k) ? this.map.get(k) : null; }
    setItem(k, v) { this.map.set(String(k), String(v)); }
    removeItem(k) { this.map.delete(String(k)); }
  }
  const win = {
    Storage: FakeStorage,
    localStorage: new FakeStorage(),
    sessionStorage: new FakeStorage(),
    location: { origin: 'https://uu.yonsai.cn', reload() { win.__reloads += 1; } },
    Headers,
    Response,
    URL,
    setTimeout,
    __calls: [],
    __reloads: 0,
    fetch: async function (input, init) {
      win.__calls.push({ input, init });
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
  };
  win.window = win;
  if (seed) {
    for (const key of Object.keys(seed)) win.localStorage.setItem(key, seed[key]);
  }
  return win;
}

test('install：设置读写被强制执行自接字段；停用后恢复平台并清除凭据', () => {
  const seedCfg = { enabled: true, apiKey: 'sk-test', baseUrl: '', modelId: 'deepseek-chat' };
  const win = createWin({
    [core.configKey]: JSON.stringify(seedCfg),
    [core.settingsKey]: JSON.stringify({ aiEngineSource: 'platform', themeId: 'forest', worldBook: 'hello' })
  });
  assert.equal(core.install(win, { ui: false }), true);

  let settings = JSON.parse(win.localStorage.getItem(core.settingsKey));
  assert.equal(settings.aiEngineSource, 'bring_own');
  assert.equal(settings.bringOwnApiKey, 'sk-test');
  assert.equal(settings.bringOwnModelId, 'deepseek-chat');
  assert.equal('bringOwnApiBaseUrl' in settings, false);
  assert.equal(settings.themeId, 'forest');
  assert.equal(settings.worldBook, 'hello');

  // 应用用旧状态写回时，我们的 setItem 钩子会重新合并，防止被覆盖成平台模式。
  win.localStorage.setItem(core.settingsKey, JSON.stringify({ aiEngineSource: 'platform', themeId: 'sakura' }));
  settings = JSON.parse(win.localStorage.getItem(core.settingsKey));
  assert.equal(settings.aiEngineSource, 'bring_own');
  assert.equal(settings.themeId, 'sakura');

  // sessionStorage 的待写入缓存同样合并。
  win.sessionStorage.setItem(core.pendingKey, JSON.stringify({ aiEngineSource: 'platform', themeId: 'paper' }));
  let pending = JSON.parse(win.sessionStorage.getItem(core.pendingKey));
  assert.equal(pending.aiEngineSource, 'bring_own');
  assert.equal(pending.themeId, 'paper');

  // 停用：恢复 platform 模式并删除 bringOwn 字段。
  win.__UU_BYOAPI__.disable();
  settings = JSON.parse(win.localStorage.getItem(core.settingsKey));
  assert.equal(settings.aiEngineSource, 'platform');
  assert.equal('bringOwnApiKey' in settings, false);
  assert.equal('bringOwnModelId' in settings, false);
  assert.equal('bringOwnApiBaseUrl' in settings, false);
  assert.equal(win.sessionStorage.getItem(core.pendingKey), null);

  win.sessionStorage.setItem(core.pendingKey, JSON.stringify({
    aiEngineSource: 'bring_own', bringOwnApiKey: 'leak', bringOwnModelId: 'old', themeId: 'night'
  }));
  pending = JSON.parse(win.sessionStorage.getItem(core.pendingKey));
  assert.equal(pending.aiEngineSource, 'platform');
  assert.equal('bringOwnApiKey' in pending, false);
  assert.equal(pending.themeId, 'night');

  // 再次启用并保存其它字段。
  win.__UU_BYOAPI__.saveConfig({ enabled: true, apiKey: 'sk-new', baseUrl: 'https://api.deepseek.com', modelId: 'deepseek-reasoner' });
  settings = JSON.parse(win.localStorage.getItem(core.settingsKey));
  assert.equal(settings.aiEngineSource, 'bring_own');
  assert.equal(settings.bringOwnApiKey, 'sk-new');
  assert.equal(settings.bringOwnApiBaseUrl, 'https://api.deepseek.com');
  assert.equal(settings.bringOwnModelId, 'deepseek-reasoner');
});

test('install：无独立配置时会导入页面里已有的官方自接配置', () => {
  const win = createWin({
    [core.settingsKey]: JSON.stringify({
      aiEngineSource: 'bring_own', bringOwnApiKey: 'sk-official', bringOwnApiBaseUrl: 'https://api.deepseek.com',
      bringOwnModelId: 'deepseek-chat', themeId: 'forest'
    })
  });
  core.install(win, { ui: false });
  const cfg = win.__UU_BYOAPI__.getConfig();
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.apiKey, 'sk-official');
  assert.equal(cfg.modelId, 'deepseek-chat');
  const settings = JSON.parse(win.localStorage.getItem(core.settingsKey));
  assert.equal(settings.aiEngineSource, 'bring_own');
  assert.equal(settings.bringOwnApiKey, 'sk-official');
});

test('install：清除后配置为空且为平台模式', () => {
  const win = createWin({
    [core.configKey]: JSON.stringify({ enabled: true, apiKey: 'sk-x', modelId: 'm' })
  });
  core.install(win, { ui: false });
  win.__UU_BYOAPI__.clear();
  const cfg = win.__UU_BYOAPI__.getConfig();
  assert.deepEqual(cfg, { enabled: false, apiKey: '', baseUrl: '', modelId: '' });
  const settings = JSON.parse(win.localStorage.getItem(core.settingsKey));
  assert.equal(settings.aiEngineSource, 'platform');
  assert.equal('bringOwnApiKey' in settings, false);
});

test('install：fetch 钩子为含密钥的请求补上 x-uu-engine-source: bring_own', async () => {
  const win = createWin({
    [core.configKey]: JSON.stringify({ enabled: true, apiKey: 'sk-test', modelId: 'deepseek-chat' })
  });
  core.install(win, { ui: false });

  const body = JSON.stringify({ bringOwnApiKey: 'sk-test', bringOwnModelId: 'deepseek-chat', scriptId: 'x' });
  await win.fetch('/api/game/turn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  let call = win.__calls.pop();
  assert.equal(new Headers(call.init.headers).get(core.engineHeader), 'bring_own');
  assert.equal(call.init.body, body);
  assert.equal(call.input, '/api/game/turn');

  // 已经带有该 header 时保持原值，不覆盖。
  await win.fetch('https://uu.yonsai.cn/api/game/turn', {
    method: 'POST', headers: { 'x-uu-engine-source': 'keep-me' }, body
  });
  call = win.__calls.pop();
  assert.equal(new Headers(call.init.headers).get(core.engineHeader), 'keep-me');

  // 没有密钥字段或密钥为空：不添加 header，且 init 原样传递。
  const plain = { method: 'POST', body: JSON.stringify({ x: 1 }) };
  await win.fetch('/api/other', plain);
  call = win.__calls.pop();
  assert.equal(call.init, plain);

  const emptyKey = { method: 'POST', body: JSON.stringify({ bringOwnApiKey: '' }) };
  await win.fetch('/api/other', emptyKey);
  call = win.__calls.pop();
  assert.equal(call.init, emptyKey);

  // 非目标站点即使 body 含密钥也不触碰。
  const evil = { method: 'POST', body };
  await win.fetch('https://evil.example/api', evil);
  call = win.__calls.pop();
  assert.equal(call.init, evil);
});

test('install：停用状态下不会自动添加 bring_own header', async () => {
  const win = createWin({
    [core.configKey]: JSON.stringify({ enabled: false, apiKey: 'sk-test', modelId: 'deepseek-chat' })
  });
  core.install(win, { ui: false });
  const init = { method: 'POST', body: JSON.stringify({ bringOwnApiKey: 'sk-test' }) };
  await win.fetch('/api/game/turn', init);
  const call = win.__calls.pop();
  assert.equal(call.init, init);
});

test('install 幂等：重复调用不会再次包裹 fetch', () => {
  const win = createWin({ [core.configKey]: JSON.stringify({ enabled: true, apiKey: 'sk-test', modelId: 'm' }) });
  assert.equal(core.install(win, { ui: false }), true);
  const wrapped = win.fetch;
  assert.equal(core.install(win, { ui: false }), true);
  assert.equal(win.fetch, wrapped);
  assert.equal(win.__UU_BYOAPI__.version, core.version);
});
