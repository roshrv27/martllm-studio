'use strict';

window.Mart = window.Mart || {};

(() => {
  const {
    state,
    dom,
    el,
    svgIcon,
    fmtCount,
    fmtContext,
    fmtPrice,
    providerHue,
    providerInitial,
    displayInfo,
    updateModelUI,
    toast,
    saveModel,
    saveFavorites,
  } = window.Mart.core;

  const API_BASE = (
    (window.MART_CONFIG && window.MART_CONFIG.apiBase) ||
    'https://api.martllm.com/v1'
  ).replace(/\/+$/, '');

  const num = (value) =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

  const normalizeModel = (model) => {
    const pricing =
      model && model.pricing && typeof model.pricing === 'object' ? model.pricing : {};
    const contextLength =
      num(model.context_length) ??
      num(model.top_provider && model.top_provider.context_length);
    const maxOutput =
      num(model.max_output_tokens) ??
      num(model.top_provider && model.top_provider.max_completion_tokens);
    const modalities =
      (model.architecture && model.architecture.input_modalities) ||
      model.input_modalities ||
      [];

    return {
      id: model.id,
      name: model.display_name || model.id,
      provider: model.owned_by || String(model.id).split('/')[0],
      contextLength,
      maxOutput,
      inputPrice: num(
        pricing.input_usd ??
          (num(pricing.prompt) !== null ? pricing.prompt * 1_000_000 : null),
      ),
      outputPrice: num(
        pricing.output_usd ??
          (num(pricing.completion) !== null ? pricing.completion * 1_000_000 : null),
      ),
      supportsReasoning: Boolean(
        model.supports_reasoning ??
          (Array.isArray(model.supported_parameters) &&
            model.supported_parameters.includes('reasoning')),
      ),
      supportsVision: Boolean(
        model.supports_vision ??
          (Array.isArray(modalities) && modalities.includes('image')),
      ),
      available: model.available !== false,
      aliases: Array.isArray(model.also_callable_as) ? model.also_callable_as : [],
    };
  };

  const normalizeModels = (payload) => {
    const list = Array.isArray(payload && payload.data)
      ? payload.data
      : Array.isArray(payload && payload.models)
        ? payload.models
        : [];

    return list
      .filter((model) => {
        if (!model || typeof model.id !== 'string' || !model.id) return false;
        if (Array.isArray(model.endpoints) && !model.endpoints.includes('/v1/chat/completions')) {
          return false;
        }
        return true;
      })
      .map(normalizeModel)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  };

  const matches = (model, query) => {
    if (!query) return true;
    const haystack = [
      model.name,
      model.id,
      model.provider,
      ...(Array.isArray(model.aliases) ? model.aliases : []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  };

  const starIcon = () =>
    svgIcon(
      '<path d="M10 2.6l2.28 4.62 5.1.74-3.69 3.6.87 5.08L10 14.24l-4.56 2.4.87-5.08-3.69-3.6 5.1-.74Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>',
    );

  const checkIcon = () =>
    svgIcon(
      '<path d="m4.5 10.5 3.4 3.4 7.6-8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    );

  const buildStar = (model) => {
    const starred = state.favorites.includes(model.id);
    const button = el('button', {
      type: 'button',
      class: `model-star${starred ? ' is-starred' : ''}`,
      'data-star': model.id,
      'aria-pressed': String(starred),
      'aria-label': `${starred ? 'Unpin' : 'Pin'} ${model.name}`,
      title: starred ? 'Unpin model' : 'Pin model to the top',
    });
    button.append(starIcon());
    return button;
  };

  const buildItem = (model) => {
    const selected = model.id === state.model;
    const info = displayInfo(model.id);
    const price =
      model.inputPrice === null && model.outputPrice === null
        ? '—'
        : `${fmtPrice(model.inputPrice)} / ${fmtPrice(model.outputPrice)}`;

    const avatar = el('span', { class: 'model-avatar', 'aria-hidden': 'true' });
    avatar.style.setProperty('--ph', providerHue(model.provider || model.id));
    avatar.textContent = providerInitial(info);

    const title = el('span', { class: 'model-title' });
    title.append(document.createTextNode(model.name));
    if (selected) {
      const check = checkIcon();
      check.classList.add('check');
      title.append(check);
    }

    const sub = el('span', { class: 'model-sub' }, el('span', { class: 'model-id', text: model.id }));
    const context = fmtContext(model.contextLength);
    if (context) sub.append(el('span', { class: 'mini-tag', text: `${context} ctx` }));
    if (model.supportsVision) sub.append(el('span', { class: 'mini-tag', text: 'vision' }));

    const priceBox = el('span', { class: 'model-price' }, price, el('small', { text: 'in / out' }));

    const item = el(
      'div',
      {
        class: `model-item${selected ? ' is-selected' : ''}`,
        role: 'option',
        'aria-selected': String(selected),
        tabindex: '0',
        'data-model-id': model.id,
        title: model.id,
      },
      avatar,
      el('span', { class: 'model-main' }, title, sub),
      priceBox,
      buildStar(model),
    );

    return item;
  };

  const buildEmpty = (query) => {
    const wrap = el('div', { class: 'model-empty' });
    wrap.append(
      document.createTextNode('No models match '),
      el('strong', { text: `“${query}”` }),
      document.createTextNode('.'),
      el('br'),
      document.createTextNode('You can still use a custom model ID below.'),
    );
    return wrap;
  };

  const renderModelList = (options = {}) => {
    const keepScroll = options.preserveScroll === true;
    const previousScroll = dom.modelList.scrollTop;
    const query = dom.modelSearch.value.trim().toLowerCase();

    if (!state.models.length) {
      dom.modelList.replaceChildren();
      dom.modelCount.textContent = state.modelsLoading ? 'Loading models…' : 'Models unavailable';

      if (state.modelsLoading) {
        dom.modelList.append(el('div', { class: 'model-empty', text: 'Loading the live catalog from MartLLM…' }));
        return;
      }

      if (state.modelsError) {
        const wrap = el('div', { class: 'model-empty' });
        wrap.append(
          el('div', { text: 'Could not load the MartLLM model list.' }),
          el('div', { class: 'mini-note', text: state.modelsError }),
          el(
            'button',
            { type: 'button', class: 'small-btn', 'data-retry-models': '' },
            'Retry',
          ),
        );
        dom.modelList.append(wrap);
        return;
      }

      dom.modelList.append(
        el('div', {
          class: 'model-empty',
          text: 'The catalog is empty. Use a custom model ID below.',
        }),
      );
      return;
    }

    const filtered = state.models.filter((model) => matches(model, query));
    const favorites = filtered.filter((model) => state.favorites.includes(model.id));
    const rest = filtered.filter((model) => !state.favorites.includes(model.id));

    const fragment = document.createDocumentFragment();

    if (favorites.length) {
      fragment.append(
        el('div', { class: 'model-group-label', text: query ? `Pinned matches` : 'Pinned' }),
      );
      for (const model of favorites) fragment.append(buildItem(model));
    }

    if (rest.length) {
      if (favorites.length) {
        fragment.append(
          el('div', { class: 'model-group-label', text: query ? 'Other matches' : 'All models' }),
        );
      }
      for (const model of rest) fragment.append(buildItem(model));
    }

    if (!filtered.length) {
      fragment.append(buildEmpty(query));
    }

    dom.modelList.replaceChildren(fragment);
    dom.modelCount.textContent = query
      ? `${fmtCount(filtered.length)} of ${fmtCount(state.models.length)} models`
      : `${fmtCount(state.models.length)} models`;

    if (keepScroll) dom.modelList.scrollTop = previousScroll;
  };

  const loadModels = async (force = false) => {
    if (state.modelsLoading) return;
    if (state.modelsLoaded && !force) return;

    const hadModels = state.models.length > 0;
    state.modelsLoading = true;
    state.modelsError = '';

    if (dom.modelDialog.open) renderModelList();

    try {
      const response = await fetch(`${API_BASE}/models`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        let message = `Model list failed (HTTP ${response.status})`;
        try {
          const payload = await response.json();
          if (payload && payload.error && payload.error.message) {
            message = payload.error.message;
          }
        } catch {
          /* keep default */
        }
        throw new Error(message);
      }

      const payload = await response.json();
      const models = normalizeModels(payload);
      state.models = models;
      state.modelMap = new Map(models.map((model) => [model.id, model]));
      state.modelsLoaded = true;
      state.modelsError = '';
      updateModelUI();
      dom.settingsModelCount.textContent = `${fmtCount(models.length)} models`;
    } catch (err) {
      state.modelsError =
        err && err.name === 'TimeoutError'
          ? 'MartLLM did not respond in time. Check your connection and retry.'
          : err.message || 'Failed to load models';
      if (hadModels && force) toast('Could not refresh models — showing the current list.');
    } finally {
      state.modelsLoading = false;
      if (dom.modelDialog.open) renderModelList();
    }
  };

  const chooseModel = (id) => {
    const next = String(id || '').trim();
    if (!next) return;
    const changed = next !== state.model;
    state.model = next;
    state.modelFromStorage = true;
    saveModel(next);
    updateModelUI();
    if (dom.modelDialog.open) dom.modelDialog.close();
    if (changed) toast(`Now using ${displayInfo(next).name}`);
  };

  const useCustomModel = () => {
    const value = dom.customModelInput.value.trim();
    if (!value) {
      dom.customModelInput.focus();
      toast('Type a model ID first, e.g. provider/model-id');
      return;
    }
    dom.customModelInput.value = '';
    chooseModel(value);
  };

  const toggleFavorite = (id) => {
    if (!id) return;
    const index = state.favorites.indexOf(id);
    if (index === -1) state.favorites.push(id);
    else state.favorites.splice(index, 1);
    saveFavorites();
    renderModelList({ preserveScroll: true });
    requestAnimationFrame(() => {
      const next = Array.from(dom.modelList.querySelectorAll('.model-star')).find(
        (button) => button.dataset.star === id,
      );
      if (next) next.focus();
    });
  };

  const visibleItems = () => Array.from(dom.modelList.querySelectorAll('.model-item'));

  const moveActive = (direction) => {
    const items = visibleItems();
    if (!items.length) return;
    const current = dom.modelList.querySelector('.model-item.is-active');
    let index = items.indexOf(current);
    if (index === -1) index = direction > 0 ? 0 : items.length - 1;
    else index = (index + direction + items.length) % items.length;
    for (const item of items) item.classList.remove('is-active');
    const active = items[index];
    active.classList.add('is-active');
    active.scrollIntoView({ block: 'nearest' });
  };

  const openModelDialog = () => {
    if (!state.modelsLoaded && !state.modelsLoading) loadModels();
    dom.modelSearch.value = '';
    renderModelList();

    if (!dom.modelDialog.open) dom.modelDialog.showModal();

    requestAnimationFrame(() => {
      dom.modelSearch.focus();
      const selected = dom.modelList.querySelector('.model-item.is-selected');
      if (selected) selected.scrollIntoView({ block: 'center' });
    });
  };

  const onSearchKeydown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const active = dom.modelList.querySelector('.model-item.is-active') || visibleItems()[0];
      if (active) chooseModel(active.dataset.modelId);
      return;
    }
    if (event.key === 'Escape' && dom.modelSearch.value) {
      event.preventDefault();
      event.stopPropagation();
      dom.modelSearch.value = '';
      renderModelList();
    }
  };

  const init = () => {
    for (const trigger of [
      dom.modelButton,
      dom.composerModelBtn,
      dom.welcomeModel,
      dom.settingsModelBtn,
    ]) {
      trigger.addEventListener('click', openModelDialog);
    }

    dom.modelSearch.addEventListener('input', () => renderModelList());
    dom.modelSearch.addEventListener('keydown', onSearchKeydown);
    dom.modelDialog.addEventListener('close', () => {
      dom.modelSearch.value = '';
      dom.customModelInput.value = '';
    });

    dom.modelList.addEventListener('click', (event) => {
      if (event.target.closest('[data-retry-models]')) {
        loadModels(true);
        return;
      }
      const star = event.target.closest('.model-star');
      if (star) {
        toggleFavorite(star.dataset.star);
        return;
      }
      const item = event.target.closest('.model-item');
      if (item) chooseModel(item.dataset.modelId);
    });

    dom.modelList.addEventListener('keydown', (event) => {
      const item = event.target.closest('.model-item');
      if (!item || event.target !== item) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        chooseModel(item.dataset.modelId);
      }
    });

    dom.customModelInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        useCustomModel();
      }
    });
    dom.useCustomModel.addEventListener('click', useCustomModel);
  };

  window.Mart.models = {
    init,
    load: loadModels,
    render: renderModelList,
    open: openModelDialog,
    choose: chooseModel,
    toggleFavorite,
  };
})();
