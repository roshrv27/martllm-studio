'use strict';

window.Mart = window.Mart || {};

(() => {
  const STORE = {
    model: 'martllm.model',
    favorites: 'martllm.favorites',
    settings: 'martllm.settings',
    chat: 'martllm.chat',
    key: 'martllm.key',
  };

  const FALLBACK_MODEL = 'deepseek/deepseek-v4.1-flash-1017';

  const $ = (id) => document.getElementById(id);

  const dom = {
    modelButton: $('modelButton'),
    modelDot: $('modelDot'),
    modelName: $('modelName'),
    keyBadge: $('keyBadge'),
    keyBadgeText: $('keyBadgeText'),
    newChatBtn: $('newChatBtn'),
    settingsBtn: $('settingsBtn'),

    welcome: $('welcome'),
    welcomeModel: $('welcomeModel'),
    welcomeModelName: $('welcomeModelName'),
    chatArea: $('chatArea'),
    chat: $('chat'),

    keyNotice: $('keyNotice'),
    keyNoticeBtn: $('keyNoticeBtn'),
    composerForm: $('composerForm'),
    promptInput: $('promptInput'),
    composerModelBtn: $('composerModelBtn'),
    composerModelDot: $('composerModelDot'),
    composerModelName: $('composerModelName'),
    sendBtn: $('sendBtn'),
    stopBtn: $('stopBtn'),
    sendHint: $('sendHint'),

    modelDialog: $('modelDialog'),
    modelSearch: $('modelSearch'),
    modelCount: $('modelCount'),
    modelList: $('modelList'),
    customModelInput: $('customModelInput'),
    useCustomModel: $('useCustomModel'),

    settingsDialog: $('settingsDialog'),
    settingsForm: $('settingsForm'),
    apiKeyInput: $('apiKeyInput'),
    toggleKeyVisibility: $('toggleKeyVisibility'),
    rememberKey: $('rememberKey'),
    keyStatus: $('keyStatus'),
    settingsModelBtn: $('settingsModelBtn'),
    settingsModelDot: $('settingsModelDot'),
    settingsModelName: $('settingsModelName'),
    settingsModelId: $('settingsModelId'),
    systemPromptInput: $('systemPromptInput'),
    temperatureInput: $('temperatureInput'),
    temperatureValue: $('temperatureValue'),
    temperatureReset: $('temperatureReset'),
    maxTokensInput: $('maxTokensInput'),
    baseUrlText: $('baseUrlText'),
    settingsModelCount: $('settingsModelCount'),
    settingsKeySource: $('settingsKeySource'),
    clearKeyBtn: $('clearKeyBtn'),

    toast: $('toast'),
  };

  const state = {
    config: {
      defaultModel: FALLBACK_MODEL,
      baseUrl: 'https://api.martllm.com/v1',
    },
    models: [],
    modelMap: new Map(),
    model: '',
    modelFromStorage: false,
    favorites: [],
    settings: { systemPrompt: '', temperature: null, maxTokens: null },
    conversation: [],
    key: '',
    keyKind: 'none',
    streaming: false,
    controller: null,
    runId: 0,
    stopRequested: false,
    modelsLoading: false,
    modelsLoaded: false,
    modelsError: '',
  };

  let tempOverride = false;
  let toastTimer = null;
  let toastHideTimer = null;

  /* ---------------------------------------------------------------- */
  /* Helpers                                                          */
  /* ---------------------------------------------------------------- */

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  };

  const svgIcon = (paths, viewBox = '0 0 20 20') => {
    const template = document.createElement('template');
    template.innerHTML = `<svg viewBox="${viewBox}" aria-hidden="true">${paths}</svg>`;
    return template.content.firstChild;
  };

  const fmtCount = (value) =>
    typeof value === 'number' ? value.toLocaleString('en-US') : '0';

  const fmtDuration = (ms) => {
    if (!Number.isFinite(ms) || ms < 0) return '—';
    const seconds = ms / 1000;
    if (seconds < 10) return `${seconds.toFixed(1)}s`;
    if (seconds < 60) return `${Math.round(seconds)}s`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes}m ${Math.round(seconds % 60)}s`;
  };

  const fmtPrice = (value) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
    if (value === 0) return '$0';
    if (value < 0.01) return `$${value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`;
    if (value < 1) return `$${value.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}`;
    if (value < 100) return `$${value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}`;
    return `$${Math.round(value)}`;
  };

  const fmtContext = (value) => {
    if (!Number.isFinite(value) || value <= 0) return '';
    if (value >= 1_000_000) {
      const millions = value / 1_000_000;
      return `${millions % 1 === 0 ? millions : millions.toFixed(1)}M`;
    }
    if (value >= 1000) return `${Math.round(value / 1000)}K`;
    return String(value);
  };

  const fmtCost = (value) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    if (value === 0) return '$0';
    if (value < 0.001) return `$${value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')}`;
    if (value < 1) return `$${value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`;
    return `$${value.toFixed(2)}`;
  };

  const readJSON = (key, fallback) => {
    try {
      const value = localStorage.getItem(key);
      if (!value) return fallback;
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  };

  const providerHue = (seed) => {
    const text = String(seed || 'mart');
    let hash = 0;
    for (let i = 0; i < text.length; i += 1) {
      hash = (hash * 31 + text.charCodeAt(i)) % 360;
    }
    return hash;
  };

  const providerInitial = (info) => {
    const source = info.provider || info.name || 'M';
    return source.trim().charAt(0).toUpperCase();
  };

  const applyDot = (node, seed) => {
    if (!node) return;
    node.style.setProperty('--dot', `hsl(${providerHue(seed)} 64% 56%)`);
  };

  const toast = (message, duration = 2600) => {
    if (!dom.toast) return;
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    requestAnimationFrame(() => dom.toast.classList.add('is-visible'));
    toastTimer = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
      toastHideTimer = setTimeout(() => {
        dom.toast.hidden = true;
      }, 220);
    }, duration);
  };

  /* ---------------------------------------------------------------- */
  /* Hydrate / persist                                                */
  /* ---------------------------------------------------------------- */

  const hydrate = () => {
    try {
      const storedModel = localStorage.getItem(STORE.model);
      if (storedModel && storedModel.trim()) {
        state.model = storedModel.trim();
        state.modelFromStorage = true;
      }
    } catch {
      /* ignore storage errors */
    }

    const favorites = readJSON(STORE.favorites, []);
    if (Array.isArray(favorites)) {
      state.favorites = favorites.filter((id) => typeof id === 'string' && id);
    }

    const settings = readJSON(STORE.settings, null);
    if (settings && typeof settings === 'object') {
      const temp = Number(settings.temperature);
      state.settings.systemPrompt =
        typeof settings.systemPrompt === 'string' ? settings.systemPrompt : '';
      state.settings.temperature =
        settings.temperature !== null &&
        settings.temperature !== undefined &&
        Number.isFinite(temp)
          ? Math.min(2, Math.max(0, temp))
          : null;
      const maxTokens = Number(settings.maxTokens);
      state.settings.maxTokens =
        Number.isInteger(maxTokens) && maxTokens > 0 && maxTokens <= 1_000_000
          ? maxTokens
          : null;
    }

    const chat = readJSON(STORE.chat, []);
    if (Array.isArray(chat)) {
      state.conversation = chat
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-80)
        .map((m) => ({
          role: m.role,
          content: m.content,
          model: typeof m.model === 'string' ? m.model : '',
          modelName: typeof m.modelName === 'string' ? m.modelName : '',
          reasoning: typeof m.reasoning === 'string' ? m.reasoning : '',
          usage: m.usage && typeof m.usage === 'object' ? m.usage : null,
          ms: Number.isFinite(m.ms) ? m.ms : null,
          stopped: Boolean(m.stopped),
          switched: Boolean(m.switched),
        }))
        .filter((m) => m.role === 'user' || m.content.trim().length > 0);
    }

    try {
      const localKey = localStorage.getItem(STORE.key);
      const sessionKey = sessionStorage.getItem(STORE.key);
      if (localKey && localKey.trim()) {
        state.key = localKey.trim();
        state.keyKind = 'local';
      } else if (sessionKey && sessionKey.trim()) {
        state.key = sessionKey.trim();
        state.keyKind = 'session';
      }
    } catch {
      /* ignore storage errors */
    }
  };

  const saveChat = () => {
    try {
      localStorage.setItem(STORE.chat, JSON.stringify(state.conversation.slice(-80)));
    } catch {
      try {
        const slim = state.conversation.slice(-30).map((m) => ({ ...m, reasoning: '' }));
        localStorage.setItem(STORE.chat, JSON.stringify(slim));
      } catch {
        /* storage full or unavailable */
      }
    }
  };

  const saveSettings = () => {
    try {
      localStorage.setItem(
        STORE.settings,
        JSON.stringify({
          systemPrompt: state.settings.systemPrompt,
          temperature: state.settings.temperature,
          maxTokens: state.settings.maxTokens,
        }),
      );
    } catch {
      /* ignore */
    }
  };

  const saveFavorites = () => {
    try {
      localStorage.setItem(STORE.favorites, JSON.stringify(state.favorites));
    } catch {
      /* ignore */
    }
  };

  const saveModel = (id) => {
    try {
      localStorage.setItem(STORE.model, id);
    } catch {
      /* ignore */
    }
  };

  /* ---------------------------------------------------------------- */
  /* Keys                                                             */
  /* ---------------------------------------------------------------- */

  const hasKey = () => Boolean(state.key);

  const saveBrowserKey = (key, remember) => {
    state.key = key;
    state.keyKind = remember ? 'local' : 'session';
    try {
      if (remember) {
        localStorage.setItem(STORE.key, key);
        sessionStorage.removeItem(STORE.key);
      } else {
        sessionStorage.setItem(STORE.key, key);
        localStorage.removeItem(STORE.key);
      }
    } catch (err) {
      console.warn('Could not persist API key:', err);
    }
  };

  const moveKeyStorage = (remember) => {
    if (!state.key) return;
    saveBrowserKey(state.key, remember);
  };

  const clearBrowserKey = () => {
    state.key = '';
    state.keyKind = 'none';
    try {
      localStorage.removeItem(STORE.key);
      sessionStorage.removeItem(STORE.key);
    } catch {
      /* ignore */
    }
    updateKeyUI();
    syncSettingsForm();
  };

  const updateKeyUI = () => {
    const ready = Boolean(state.key);
    const sessionOnly = ready && state.keyKind === 'session';

    dom.keyBadge.classList.toggle('is-ready', ready);
    dom.keyBadge.classList.toggle('is-missing', !ready);
    dom.keyBadgeText.textContent = ready ? 'Key saved' : 'Add key';
    dom.keyBadge.title = ready
      ? 'Using a key saved in this browser — click to manage'
      : 'Add your MartLLM API key';

    dom.keyNotice.hidden = ready;

    dom.keyStatus.className = ready ? 'status-pill is-ready' : 'status-pill is-missing';
    dom.keyStatus.innerHTML = `<span></span>${ready ? 'Browser key' : 'Missing'}`;

    dom.settingsKeySource.textContent = ready
      ? sessionOnly
        ? 'session-only key'
        : 'key saved in this browser'
      : 'no key configured';

    dom.apiKeyInput.placeholder = ready
      ? 'Saved — paste a new key to replace'
      : 'ull_…';

    if (!dom.settingsDialog.open) dom.apiKeyInput.value = '';
  };

  /* ---------------------------------------------------------------- */
  /* Models / labels                                                  */
  /* ---------------------------------------------------------------- */

  const displayInfo = (id) => {
    if (!id) return { id: '', name: 'No model', provider: '', custom: true };
    const known = state.modelMap.get(id);
    if (known) return known;
    return {
      id,
      name: (id.split('/').pop() || id).replace(/[-_]/g, ' '),
      provider: id.split('/')[0] || '',
      contextLength: null,
      inputPrice: null,
      outputPrice: null,
      custom: true,
    };
  };

  const updateModelUI = () => {
    const info = displayInfo(state.model || FALLBACK_MODEL);
    const dotSeed = info.provider || info.id;

    dom.modelName.textContent = info.name || info.id;
    dom.modelButton.title = `${info.name} — ${info.id} (⌘K)`;
    dom.composerModelName.textContent = info.id;
    dom.composerModelBtn.title = `${info.name} — ${info.id}`;
    dom.welcomeModelName.textContent = info.id;
    dom.settingsModelName.textContent = info.name || info.id;
    dom.settingsModelId.textContent = info.id;

    for (const dot of [dom.modelDot, dom.composerModelDot, dom.settingsModelDot]) {
      applyDot(dot, dotSeed);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Settings dialog                                                  */
  /* ---------------------------------------------------------------- */

  const updateTempUI = () => {
    const value = Number(dom.temperatureInput.value);
    dom.temperatureValue.textContent = tempOverride ? value.toFixed(1) : 'provider default';
    dom.temperatureReset.hidden = !tempOverride;
  };

  const syncSettingsForm = () => {
    updateModelUI();

    dom.systemPromptInput.value = state.settings.systemPrompt || '';
    tempOverride = state.settings.temperature !== null && state.settings.temperature !== undefined;
    dom.temperatureInput.value = tempOverride ? state.settings.temperature : 1;
    updateTempUI();
    dom.maxTokensInput.value = state.settings.maxTokens || '';

    dom.apiKeyInput.value = '';
    dom.apiKeyInput.type = 'password';
    dom.toggleKeyVisibility.textContent = 'Show';
    dom.rememberKey.checked = state.keyKind !== 'session';

    dom.baseUrlText.textContent = state.config.baseUrl;
    dom.settingsModelCount.textContent = state.models.length
      ? `${fmtCount(state.models.length)} models`
      : '—';

    updateKeyUI();
  };

  const openSettings = (focusKey = false) => {
    syncSettingsForm();
    if (!dom.settingsDialog.open) dom.settingsDialog.showModal();
    if (focusKey) {
      requestAnimationFrame(() => dom.apiKeyInput.focus());
    }
  };

  const closeDialog = (dialog) => {
    if (dialog && dialog.open) dialog.close();
  };

  const onSettingsSubmit = (event) => {
    event.preventDefault();

    const typedKey = dom.apiKeyInput.value.trim();
    const remember = dom.rememberKey.checked;

    const maxRaw = dom.maxTokensInput.value.trim();
    let maxTokens = null;
    if (maxRaw) {
      const value = Number(maxRaw);
      if (!Number.isInteger(value) || value < 1 || value > 1_000_000) {
        toast('Max tokens must be a whole number between 1 and 1,000,000.');
        dom.maxTokensInput.focus();
        return;
      }
      maxTokens = value;
    }

    const temperature = tempOverride
      ? Math.min(2, Math.max(0, Number(dom.temperatureInput.value)))
      : null;

    if (typedKey) saveBrowserKey(typedKey, remember);
    else if (state.key) moveKeyStorage(remember);

    state.settings = {
      systemPrompt: dom.systemPromptInput.value.trim(),
      temperature,
      maxTokens,
    };
    saveSettings();
    updateKeyUI();
    dom.settingsDialog.close();
    toast('Settings saved');
  };

  /* ---------------------------------------------------------------- */
  /* Config                                                           */
  /* ---------------------------------------------------------------- */

  const loadConfig = () => {
    const config = window.MART_CONFIG && typeof window.MART_CONFIG === 'object'
      ? window.MART_CONFIG
      : {};

    state.config = {
      defaultModel: config.defaultModel || FALLBACK_MODEL,
      baseUrl: (config.apiBase || 'https://api.martllm.com/v1').replace(/\/+$/, ''),
    };

    if (!state.modelFromStorage && state.config.defaultModel) {
      state.model = state.config.defaultModel;
    }
    if (!state.model) state.model = FALLBACK_MODEL;

    updateModelUI();
    updateKeyUI();
    dom.baseUrlText.textContent = state.config.baseUrl;
    return state.config;
  };

  /* ---------------------------------------------------------------- */
  /* Init + events                                                    */
  /* ---------------------------------------------------------------- */

  const init = () => {
    hydrate();
    if (!state.model) state.model = FALLBACK_MODEL;

    dom.settingsBtn.addEventListener('click', () => openSettings(false));
    dom.keyBadge.addEventListener('click', () => openSettings(false));
    dom.keyNoticeBtn.addEventListener('click', () => openSettings(true));

    dom.settingsForm.addEventListener('submit', onSettingsSubmit);

    dom.toggleKeyVisibility.addEventListener('click', () => {
      const showing = dom.apiKeyInput.type === 'text';
      dom.apiKeyInput.type = showing ? 'password' : 'text';
      dom.toggleKeyVisibility.textContent = showing ? 'Show' : 'Hide';
      if (!showing) dom.apiKeyInput.focus();
    });

    dom.clearKeyBtn.addEventListener('click', () => {
      const hadKey = Boolean(state.key);
      clearBrowserKey();
      if (hadKey) toast('Saved browser key cleared');
      else toast('There is no browser key to clear');
    });

    dom.temperatureInput.addEventListener('input', () => {
      tempOverride = true;
      updateTempUI();
    });

    dom.temperatureReset.addEventListener('click', () => {
      tempOverride = false;
      dom.temperatureInput.value = 1;
      updateTempUI();
    });

    document.addEventListener('click', (event) => {
      const closer = event.target.closest('[data-close-dialog]');
      if (closer) {
        closeDialog(closer.closest('dialog'));
        return;
      }
      const dialog = event.target.closest('dialog');
      if (dialog && event.target === dialog) closeDialog(dialog);
    });

    updateModelUI();
    updateKeyUI();
  };

  window.Mart.core = {
    STORE,
    FALLBACK_MODEL,
    state,
    dom,
    el,
    svgIcon,
    fmtCount,
    fmtDuration,
    fmtPrice,
    fmtContext,
    fmtCost,
    providerHue,
    providerInitial,
    applyDot,
    toast,
    hydrate,
    saveChat,
    saveSettings,
    saveFavorites,
    saveModel,
    hasKey,
    saveBrowserKey,
    clearBrowserKey,
    updateKeyUI,
    updateModelUI,
    displayInfo,
    openSettings,
    syncSettingsForm,
    updateTempUI,
    closeDialog,
    loadConfig,
    init,
  };
})();
