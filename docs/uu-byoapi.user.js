// ==UserScript==
// @name         UU模拟器 · 自接 API（自带密钥版）
// @namespace    https://local.uu-byoapi/
// @version      1.0.0
// @description  配置并强制启用 UU 模拟器官方的「自接 API / bring_own」模式：用自己的 OpenAI 兼容 API Key、模型 ID 与 Base URL 游玩，不扣平台 UU币对话费。
// @author       local
// @match        https://uu.yonsai.cn/*
// @match        https://play.uugame.ai/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

(function (global) {
  'use strict';

  const VERSION = '1.0.0';
  const CONFIG_KEY = 'uu-byoapi:config';
  const SETTINGS_KEY = 'uu-game-settings';
  const PENDING_KEY = 'uu-game-settings:pending-write';
  const INSTALL_FLAG = '__UU_BYOAPI_INSTALLED__';
  const ENGINE_HEADER = 'x-uu-engine-source';
  const ENGINE_SOURCE = 'bring_own';
  const DEFAULT_BASE_URL = 'https://api.deepseek.com';
  const MAX_KEY = 2048;
  const MAX_BASE_URL = 512;
  const MAX_MODEL = 256;

  function isTargetHost(hostname) {
    return /(^|\.)(yonsai\.cn|uugame\.ai)$/i.test(String(hostname || ''));
  }

  function normalizeConfig(input) {
    const raw = input && typeof input === 'object' ? input : {};
    const apiKeyRaw = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
    const baseRaw = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/+$/, '') : '';
    const modelRaw = typeof raw.modelId === 'string' ? raw.modelId.trim() : '';
    const apiKey = apiKeyRaw.length > MAX_KEY ? apiKeyRaw.slice(0, MAX_KEY) : apiKeyRaw;
    const baseUrl = baseRaw.length > MAX_BASE_URL ? baseRaw.slice(0, MAX_BASE_URL) : baseRaw;
    const modelId = modelRaw.length > MAX_MODEL ? modelRaw.slice(0, MAX_MODEL) : modelRaw;
    const canUse = !!(apiKey && modelId);
    const enabled = raw.enabled === undefined ? canUse : (raw.enabled === true && canUse);
    return { enabled: enabled, apiKey: apiKey, baseUrl: baseUrl, modelId: modelId };
  }

  function applyConfigToSettings(settings, config) {
    const out = Object.assign({}, settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {});
    const cfg = config && typeof config === 'object' ? config : null;
    if (cfg && cfg.enabled && cfg.apiKey && cfg.modelId) {
      out.aiEngineSource = ENGINE_SOURCE;
      out.bringOwnApiKey = cfg.apiKey;
      out.bringOwnModelId = cfg.modelId;
      if (cfg.baseUrl) out.bringOwnApiBaseUrl = cfg.baseUrl;
      else delete out.bringOwnApiBaseUrl;
    } else if (cfg) {
      out.aiEngineSource = 'platform';
      delete out.bringOwnApiKey;
      delete out.bringOwnApiBaseUrl;
      delete out.bringOwnModelId;
    }
    return out;
  }

  function extractConfigFromSettings(settings) {
    if (!settings || typeof settings !== 'object') return null;
    if (settings.aiEngineSource !== ENGINE_SOURCE) return null;
    const key = typeof settings.bringOwnApiKey === 'string' ? settings.bringOwnApiKey.trim() : '';
    const model = typeof settings.bringOwnModelId === 'string' ? settings.bringOwnModelId.trim() : '';
    if (!key || !model) return null;
    return normalizeConfig({
      enabled: true,
      apiKey: key,
      baseUrl: settings.bringOwnApiBaseUrl,
      modelId: model
    });
  }

  function hasNonEmptyBringOwnKey(body) {
    if (typeof body !== 'string') return false;
    const marker = '"bringOwnApiKey"';
    const at = body.indexOf(marker);
    if (at < 0) return false;
    const tail = body.slice(at + marker.length, at + marker.length + 16);
    // 必须是 "bringOwnApiKey": "非空值"，避免把普通字符串内容误判成字段。
    return /^\s*:\s*"(?!\s*")/.test(tail);
  }

  function normalizeModels(rawModels) {
    if (!Array.isArray(rawModels)) return [];
    const seen = new Set();
    const out = [];
    for (const item of rawModels) {
      let id = '';
      if (typeof item === 'string') id = item.trim();
      else if (item && typeof item === 'object') {
        const v = item.id !== undefined ? item.id : (item.model !== undefined ? item.model : item.name);
        if (typeof v === 'string') id = v.trim();
      }
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }

  function formatMoney(value, currency) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
    const cur = String(currency || '').toUpperCase();
    const symbol = cur === 'USD' ? '$' : (cur === 'CNY' || cur === 'RMB' ? '¥' : '');
    return (symbol || '') + value.toFixed(2) + (symbol ? '' : (cur ? ' ' + cur : ''));
  }

  function install(win, opts) {
    opts = opts || {};
    if (!win) return false;
    if (win[INSTALL_FLAG]) return true;

    const doc = win.document;
    const NativeHeaders = win.Headers || (typeof Headers !== 'undefined' ? Headers : null);
    const NativeURL = win.URL || URL;
    const base = (win.location && win.location.origin && win.location.origin !== 'null')
      ? win.location.origin
      : 'https://uu.yonsai.cn';

    let storage = null;
    try { storage = win.localStorage; } catch (e) { storage = null; }
    const proto = storage ? Object.getPrototypeOf(storage) : null;
    if (!storage || !proto || typeof proto.getItem !== 'function' || typeof proto.setItem !== 'function') {
      return false;
    }
    const nativeGet = proto.getItem;
    const nativeSet = proto.setItem;

    let loaded = null;
    try {
      const rawConfig = nativeGet.call(storage, CONFIG_KEY);
      if (rawConfig) loaded = normalizeConfig(JSON.parse(rawConfig));
    } catch (e) { loaded = null; }
    if (!loaded) {
      try {
        const rawSettings = nativeGet.call(storage, SETTINGS_KEY);
        if (rawSettings) loaded = extractConfigFromSettings(JSON.parse(rawSettings));
      } catch (e) { loaded = null; }
    }
    const state = { config: loaded || { enabled: false, apiKey: '', baseUrl: '', modelId: '' } };

    // 让页面每次读写设置（包括 pending-write 会话缓存）都看到自接 API 字段。
    if (!proto.__uuByoapiHooked) {
      proto.getItem = function (key) {
        const k = String(key);
        const raw = nativeGet.call(this, k);
        if (k !== SETTINGS_KEY && k !== PENDING_KEY) return raw;
        if (raw === null || raw === undefined) {
          if (k === PENDING_KEY) return raw;
          return JSON.stringify(applyConfigToSettings({}, state.config));
        }
        let obj;
        try { obj = JSON.parse(String(raw)); } catch (e) { return raw; }
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return raw;
        return JSON.stringify(applyConfigToSettings(obj, state.config));
      };
      proto.setItem = function (key, value) {
        const k = String(key);
        let next = value;
        if (k === SETTINGS_KEY || k === PENDING_KEY) {
          try {
            const obj = JSON.parse(String(value));
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              next = JSON.stringify(applyConfigToSettings(obj, state.config));
            }
          } catch (e) {}
        }
        return nativeSet.call(this, k, next);
      };
      try {
        Object.defineProperty(proto, '__uuByoapiHooked', { value: true, configurable: true });
      } catch (e) { proto.__uuByoapiHooked = true; }
    }

    function persistConfig(nextConfig) {
      state.config = normalizeConfig(nextConfig);
      try { nativeSet.call(storage, CONFIG_KEY, JSON.stringify(state.config)); } catch (e) {}
      try {
        const raw = nativeGet.call(storage, SETTINGS_KEY);
        let obj = {};
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
        }
        nativeSet.call(storage, SETTINGS_KEY, JSON.stringify(applyConfigToSettings(obj, state.config)));
      } catch (e) {}
      try {
        if (win.sessionStorage) win.sessionStorage.removeItem(PENDING_KEY);
      } catch (e) {}
      refreshBadge();
      return state.config;
    }

    if (state.config.enabled) {
      try {
        const raw = nativeGet.call(storage, SETTINGS_KEY);
        let obj = {};
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
        }
        nativeSet.call(storage, SETTINGS_KEY, JSON.stringify(applyConfigToSettings(obj, state.config)));
      } catch (e) {}
    }

    const nativeFetch = win.fetch;
    if (typeof nativeFetch === 'function') {
      win.fetch = function (input, init) {
        let nextInit = init;
        try {
          if (state.config.enabled && init && typeof init.body === 'string' && hasNonEmptyBringOwnKey(init.body)) {
            const rawUrl = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
            if (rawUrl) {
              const u = new NativeURL(rawUrl, base);
              if (isTargetHost(u.hostname)) {
                const headers = new NativeHeaders(init.headers || (input && input.headers) || {});
                if (!headers.has(ENGINE_HEADER)) {
                  headers.set(ENGINE_HEADER, ENGINE_SOURCE);
                  nextInit = Object.assign({}, init, { headers: headers });
                }
              }
            }
          }
        } catch (e) {}
        if (nextInit === init) return nativeFetch.apply(this, arguments);
        return nativeFetch.call(this, input, nextInit);
      };
    }

    let badgeButton = null;
    let panelHost = null;
    let escHandler = null;

    function badgeLabel() {
      const c = state.config;
      if (c.enabled) {
        const model = c.modelId.length > 18 ? c.modelId.slice(0, 17) + '…' : c.modelId;
        return '自接 API · 已启用 · ' + model;
      }
      if (c.apiKey && c.modelId) return '自接 API · 已停用（点此启用）';
      return '自接 API · 未配置（点此设置）';
    }

    function refreshBadge() {
      if (!badgeButton) return;
      badgeButton.textContent = badgeLabel();
      const on = state.config.enabled;
      badgeButton.style.background = on
        ? 'linear-gradient(180deg,#a5b4fc,#6366f1)'
        : 'linear-gradient(180deg,#e2e8f0,#94a3b8)';
      badgeButton.style.color = on ? '#ffffff' : '#0f172a';
    }

    async function apiPost(path, payload) {
      const resp = await nativeFetch.call(win, path, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', [ENGINE_HEADER]: ENGINE_SOURCE },
        body: JSON.stringify(payload)
      });
      let data = {};
      try { data = await resp.json(); } catch (e) {}
      if (!resp.ok) {
        const message = data && (data.error || data.message);
        throw new Error(typeof message === 'string' && message.trim() ? message : '请求失败（' + resp.status + '）');
      }
      return data || {};
    }

    function closePanel() {
      if (escHandler) {
        try { doc.removeEventListener('keydown', escHandler); } catch (e) {}
        escHandler = null;
      }
      if (panelHost && panelHost.parentNode) panelHost.parentNode.removeChild(panelHost);
      panelHost = null;
    }

    function openPanel() {
      if (opts.ui === false || !doc) return;
      closePanel();
      try {
        panelHost = doc.createElement('div');
        panelHost.id = 'uu-byoapi-panel';
        panelHost.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:auto;';
        const root = typeof panelHost.attachShadow === 'function' ? panelHost.attachShadow({ mode: 'open' }) : panelHost;
        root.innerHTML = [
          '<style>',
          '*,*::before,*::after{box-sizing:border-box;}',
          '.overlay{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.56);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#0f172a;}',
          '.panel{width:min(94vw,468px);max-height:88vh;overflow-y:auto;border-radius:18px;background:#ffffff;box-shadow:0 24px 70px rgba(15,23,42,.38);padding:18px 18px 16px;line-height:1.45;}',
          '.head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px;}',
          '.title{font-size:17px;font-weight:800;letter-spacing:.2px;color:#1e1b4b;}',
          '.sub{font-size:12px;color:#64748b;margin:0 0 12px;}',
          '.close{all:unset;cursor:pointer;width:30px;height:30px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:20px;line-height:1;color:#64748b;background:#f1f5f9;}',
          '.close:hover{background:#e2e8f0;color:#0f172a;}',
          '.status{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;margin-bottom:12px;}',
          '.status.on{background:#dcfce7;color:#166534;}',
          '.status.off{background:#f1f5f9;color:#475569;}',
          'label.field{display:block;font-size:12px;font-weight:700;color:#334155;margin:10px 0 5px;}',
          'input[type=text],input[type=password]{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:9px 11px;font-size:13px;color:#0f172a;background:#f8fafc;outline:none;font-family:inherit;}',
          'input[type=text]:focus,input[type=password]:focus{border-color:#6366f1;box-shadow:0 0 0 3px rgba(99,102,241,.16);background:#fff;}',
          '.hint{font-size:11px;color:#64748b;margin-top:4px;}',
          '.row{display:flex;gap:8px;align-items:stretch;}',
          '.row input{flex:1;min-width:0;}',
          '.btn{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:10px;padding:8px 12px;font-size:12.5px;font-weight:700;white-space:nowrap;user-select:none;border:1px solid transparent;}',
          '.btn:active{transform:translateY(1px);}',
          '.btn[disabled]{opacity:.45;cursor:not-allowed;transform:none;}',
          '.btn-secondary{background:#f1f5f9;border-color:#cbd5e1;color:#334155;}',
          '.btn-secondary:hover:not([disabled]){background:#e2e8f0;}',
          '.btn-primary{background:linear-gradient(180deg,#6366f1,#4f46e5);color:#fff;box-shadow:0 4px 12px rgba(79,70,229,.28);}',
          '.btn-primary:hover:not([disabled]){background:linear-gradient(180deg,#4f46e5,#4338ca);}',
          '.btn-danger{background:#fff1f2;border-color:#fecdd3;color:#be123c;}',
          '.btn-danger:hover:not([disabled]){background:#ffe4e6;}',
          'select{width:100%;margin-top:6px;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font-size:13px;background:#fff;color:#0f172a;font-family:inherit;}',
          '.box{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#f8fafc;margin-top:12px;}',
          '.box-title{font-size:12px;font-weight:800;color:#334155;margin-bottom:6px;}',
          '.balance{font-size:12.5px;color:#334155;line-height:1.55;white-space:pre-line;}',
          '.notice{margin-top:12px;border-radius:12px;padding:10px 12px;background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;font-size:11.5px;line-height:1.65;}',
          '.msg{min-height:18px;margin-top:10px;font-size:12px;font-weight:600;color:#475569;white-space:pre-wrap;word-break:break-word;}',
          '.msg.err{color:#dc2626;}',
          '.msg.ok{color:#15803d;}',
          '.msg.warn{color:#b45309;}',
          '.foot{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:12px;}',
          '.check{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:#64748b;margin-top:5px;cursor:pointer;user-select:none;}',
          '</style>',
          '<div class="overlay" data-role="overlay">',
          '  <div class="panel" role="dialog" aria-modal="true" aria-label="自接 API 配置">',
          '    <div class="head"><div class="title">自接 API 配置</div><button type="button" class="close" data-role="close" aria-label="关闭">×</button></div>',
          '    <p class="sub">使用自己的 OpenAI 兼容 API Key 游玩，不扣平台 UU币对话费。</p>',
          '    <div class="status" data-role="status"></div>',
          '    <label class="field" for="uu-byo-key">API Key</label>',
          '    <input id="uu-byo-key" type="password" autocomplete="off" spellcheck="false" placeholder="sk-…">',
          '    <label class="check"><input type="checkbox" data-role="show-key"> 显示密钥</label>',
          '    <label class="field" for="uu-byo-base">Base URL（可选）</label>',
          '    <input id="uu-byo-base" type="text" autocomplete="off" spellcheck="false" placeholder="https://api.deepseek.com">',
          '    <div class="hint">留空 = 默认 DeepSeek 官方 API。也可填写中转站或 OpenAI 兼容网关地址。</div>',
          '    <label class="field" for="uu-byo-model">模型 ID（必填）</label>',
          '    <div class="row">',
          '      <input id="uu-byo-model" type="text" autocomplete="off" spellcheck="false" placeholder="例如 deepseek-chat">',
          '      <button type="button" class="btn btn-secondary" data-role="models">获取模型列表</button>',
          '    </div>',
          '    <select data-role="model-select" hidden aria-label="从列表选择模型"></select>',
          '    <div class="box">',
          '      <div class="box-title">中转站余额</div>',
          '      <button type="button" class="btn btn-secondary" data-role="balance" style="width:100%;">查询余额</button>',
          '      <div class="balance" data-role="balance-out" style="margin-top:6px;color:#64748b;">点击查询你的 API 网关余额。</div>',
          '    </div>',
          '    <div class="notice">密钥仅保存在本机浏览器 localStorage，并在游玩时随请求发给 UU 官方网关，由网关调用你的 API。Base URL 留空默认 DeepSeek 官方。公开剧本每部可免费试玩 20 个 AI 回合，用尽后需按官方规则一次性解锁（自己的作品不限）；解锁由服务器判定。</div>',
          '    <div class="msg" data-role="msg"></div>',
          '    <div class="foot">',
          '      <button type="button" class="btn btn-danger" data-role="clear">清除密钥</button>',
          '      <button type="button" class="btn btn-secondary" data-role="disable">停用（恢复平台）</button>',
          '      <button type="button" class="btn btn-primary" data-role="save">保存并启用</button>',
          '    </div>',
          '  </div>',
          '</div>'
        ].join('');

        const q = function (sel) { return root.querySelector(sel); };
        const overlay = q('[data-role="overlay"]');
        const statusEl = q('[data-role="status"]');
        const keyInput = q('#uu-byo-key');
        const showKey = q('[data-role="show-key"]');
        const baseInput = q('#uu-byo-base');
        const modelInput = q('#uu-byo-model');
        const modelSelect = q('[data-role="model-select"]');
        const modelsBtn = q('[data-role="models"]');
        const balanceBtn = q('[data-role="balance"]');
        const balanceOut = q('[data-role="balance-out"]');
        const msgEl = q('[data-role="msg"]');
        const saveBtn = q('[data-role="save"]');
        const disableBtn = q('[data-role="disable"]');
        const clearBtn = q('[data-role="clear"]');
        const closeBtn = q('[data-role="close"]');

        function setMsg(text, kind) {
          msgEl.textContent = text || '';
          msgEl.className = 'msg' + (kind ? ' ' + kind : '');
        }
        function paintStatus() {
          const c = state.config;
          if (c.enabled) {
            statusEl.className = 'status on';
            statusEl.textContent = '当前：自接 API 已启用 · ' + c.modelId;
          } else if (c.apiKey && c.modelId) {
            statusEl.className = 'status off';
            statusEl.textContent = '当前：已停用（平台模式）';
          } else {
            statusEl.className = 'status off';
            statusEl.textContent = '当前：未配置（平台模式）';
          }
        }
        function payload() {
          const key = keyInput.value.trim();
          const baseUrl = baseInput.value.trim();
          const extra = { bringOwnApiKey: key };
          if (baseUrl) extra.bringOwnApiBaseUrl = baseUrl;
          return extra;
        }
        function setBusy(button, busy, busyText) {
          if (!button.dataset.originalText) button.dataset.originalText = button.textContent;
          button.disabled = !!busy;
          button.textContent = busy ? busyText : button.dataset.originalText;
        }

        keyInput.value = state.config.apiKey || '';
        baseInput.value = state.config.baseUrl || '';
        modelInput.value = state.config.modelId || '';
        paintStatus();

        closeBtn.addEventListener('click', closePanel);
        overlay.addEventListener('click', function (ev) { if (ev.target === overlay) closePanel(); });
        escHandler = function (ev) { if (ev.key === 'Escape') closePanel(); };
        doc.addEventListener('keydown', escHandler);

        showKey.addEventListener('change', function () {
          keyInput.type = showKey.checked ? 'text' : 'password';
        });
        modelSelect.addEventListener('change', function () {
          if (modelSelect.value) modelInput.value = modelSelect.value;
        });

        modelsBtn.addEventListener('click', async function () {
          const key = keyInput.value.trim();
          if (!key) { setMsg('请先填写 API Key', 'err'); keyInput.focus(); return; }
          setBusy(modelsBtn, true, '获取中…');
          setMsg('正在向官方网关查询模型列表…', '');
          try {
            const data = await apiPost('/api/game/bring-own-models', payload());
            const models = normalizeModels(data.models);
            if (models.length === 0) {
              modelSelect.hidden = true;
              setMsg('列表为空，请手动输入模型 ID', 'warn');
            } else {
              modelSelect.innerHTML = '';
              const placeholder = doc.createElement('option');
              placeholder.value = '';
              placeholder.textContent = '从列表选择（' + models.length + ' 个模型）…';
              modelSelect.appendChild(placeholder);
              for (const id of models) {
                const option = doc.createElement('option');
                option.value = id;
                option.textContent = id;
                modelSelect.appendChild(option);
              }
              modelSelect.hidden = false;
              const current = modelInput.value.trim();
              if (current && models.includes(current)) modelSelect.value = current;
              setMsg('已拉取 ' + models.length + ' 个模型，可在下拉框选择或直接填写。', 'ok');
            }
          } catch (err) {
            modelSelect.hidden = true;
            setMsg('获取模型列表失败：' + (err && err.message ? err.message : String(err)), 'err');
          } finally {
            setBusy(modelsBtn, false);
          }
        });

        balanceBtn.addEventListener('click', async function () {
          const key = keyInput.value.trim();
          if (!key) { setMsg('请先填写 API Key', 'err'); keyInput.focus(); return; }
          setBusy(balanceBtn, true, '查询中…');
          balanceOut.style.color = '#64748b';
          balanceOut.textContent = '正在查询…';
          try {
            const data = await apiPost('/api/game/bring-own-balance', payload());
            if (data.available === false) {
              balanceOut.textContent = '该网关不支持余额查询，请前往中转站后台查看余额。';
            } else if (data.quotaUnlimited) {
              balanceOut.textContent = '不限 / 共享额度\n已消耗：' + formatMoney(data.consumed, data.currency);
            } else {
              balanceOut.textContent = '可用余额：' + formatMoney(data.remaining, data.currency) +
                '\n已消耗：' + formatMoney(data.consumed, data.currency);
            }
            balanceOut.style.color = '#0f172a';
            setMsg('余额查询完成。', 'ok');
          } catch (err) {
            balanceOut.textContent = '查询失败';
            balanceOut.style.color = '#dc2626';
            setMsg('查询余额失败：' + (err && err.message ? err.message : String(err)), 'err');
          } finally {
            setBusy(balanceBtn, false);
          }
        });

        saveBtn.addEventListener('click', function () {
          const key = keyInput.value.trim();
          const baseUrl = baseInput.value.trim();
          const model = modelInput.value.trim();
          if (!key) { setMsg('请先填写 API Key', 'err'); keyInput.focus(); return; }
          if (!model) { setMsg('请填写网关模型 ID：可点「获取模型列表」选择，或手动输入', 'err'); modelInput.focus(); return; }
          persistConfig({ enabled: true, apiKey: key, baseUrl: baseUrl, modelId: model });
          paintStatus();
          setMsg('已保存并启用自接 API，正在刷新页面…', 'ok');
          saveBtn.disabled = true;
          win.setTimeout(function () {
            try { win.location.reload(); } catch (e) {}
          }, 160);
        });

        disableBtn.addEventListener('click', function () {
          persistConfig({
            enabled: false,
            apiKey: state.config.apiKey,
            baseUrl: state.config.baseUrl,
            modelId: state.config.modelId
          });
          setMsg('已停用自接 API，恢复平台模式，正在刷新页面…', 'ok');
          win.setTimeout(function () {
            try { win.location.reload(); } catch (e) {}
          }, 160);
        });

        clearBtn.addEventListener('click', function () {
          keyInput.value = '';
          baseInput.value = '';
          modelInput.value = '';
          persistConfig({ enabled: false, apiKey: '', baseUrl: '', modelId: '' });
          paintStatus();
          setMsg('已清除本机保存的自接 API 密钥与模型配置，正在刷新页面…', 'ok');
          win.setTimeout(function () {
            try { win.location.reload(); } catch (e) {}
          }, 160);
        });

        (doc.body || doc.documentElement).appendChild(panelHost);
        try { keyInput.focus(); } catch (e) {}
      } catch (e) {
        panelHost = null;
      }
    }

    function mountBadge() {
      if (opts.ui === false || !doc || doc.getElementById('uu-byoapi-badge')) return;
      try {
        const host = doc.createElement('div');
        host.id = 'uu-byoapi-badge';
        // 固定在左下角；bottom:48px 给「无限币」脚本的徽标留出位置，两者可同时使用。
        host.style.cssText = 'position:fixed;left:10px;bottom:48px;z-index:2147483646;pointer-events:auto;';
        const root = typeof host.attachShadow === 'function' ? host.attachShadow({ mode: 'open' }) : host;
        const style = doc.createElement('style');
        style.textContent = '#uu-byoapi-badge-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;font:600 12px/1.2 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;border:1px solid rgba(49,46,129,.35);box-shadow:0 4px 14px rgba(0,0,0,.18);opacity:.95;user-select:none;white-space:nowrap;cursor:pointer;}';
        const button = doc.createElement('button');
        button.type = 'button';
        button.id = 'uu-byoapi-badge-btn';
        button.textContent = badgeLabel();
        button.style.background = state.config.enabled
          ? 'linear-gradient(180deg,#a5b4fc,#6366f1)'
          : 'linear-gradient(180deg,#e2e8f0,#94a3b8)';
        button.style.color = state.config.enabled ? '#ffffff' : '#0f172a';
        button.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          openPanel();
        });
        root.appendChild(style);
        root.appendChild(button);
        (doc.body || doc.documentElement).appendChild(host);
        badgeButton = button;
        refreshBadge();
      } catch (e) {}
    }

    if (doc && opts.ui !== false) {
      if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mountBadge, { once: true });
      else mountBadge();
    }

    win[INSTALL_FLAG] = true;
    win.__UU_BYOAPI__ = {
      version: VERSION,
      defaultBaseUrl: DEFAULT_BASE_URL,
      getConfig: function () { return Object.assign({}, state.config); },
      saveConfig: function (next) { return persistConfig(Object.assign({}, state.config, next || {})); },
      disable: function () { return persistConfig({ enabled: false, apiKey: state.config.apiKey, baseUrl: state.config.baseUrl, modelId: state.config.modelId }); },
      clear: function () { return persistConfig({ enabled: false, apiKey: '', baseUrl: '', modelId: '' }); },
      openPanel: openPanel,
      closePanel: closePanel,
      normalizeConfig: normalizeConfig,
      applyConfigToSettings: applyConfigToSettings
    };
    return true;
  }

  const exported = {
    version: VERSION,
    configKey: CONFIG_KEY,
    settingsKey: SETTINGS_KEY,
    pendingKey: PENDING_KEY,
    engineHeader: ENGINE_HEADER,
    defaultBaseUrl: DEFAULT_BASE_URL,
    normalizeConfig: normalizeConfig,
    applyConfigToSettings: applyConfigToSettings,
    extractConfigFromSettings: extractConfigFromSettings,
    hasNonEmptyBringOwnKey: hasNonEmptyBringOwnKey,
    normalizeModels: normalizeModels,
    formatMoney: formatMoney,
    install: install
  };

  if (global && global.window === global && typeof global.document !== 'undefined') {
    install(global);
  } else if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
