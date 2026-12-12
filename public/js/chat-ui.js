'use strict';

window.Mart = window.Mart || {};

(() => {
  const {
    state,
    dom,
    el,
    svgIcon,
    fmtCount,
    fmtDuration,
    fmtCost,
    displayInfo,
    toast,
    openSettings,
  } = window.Mart.core;

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied to clipboard');
      return true;
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.append(area);
        area.select();
        document.execCommand('copy');
        area.remove();
        toast('Copied to clipboard');
        return true;
      } catch {
        toast('Could not copy to clipboard');
        return false;
      }
    }
  };

  const isNearBottom = () =>
    dom.chatArea.scrollHeight - dom.chatArea.scrollTop - dom.chatArea.clientHeight < 150;

  const scrollToBottom = (force = false) => {
    if (!force && !isNearBottom()) return;
    dom.chatArea.scrollTop = dom.chatArea.scrollHeight;
  };

  const showWelcome = () => {
    dom.welcome.hidden = false;
  };

  const hideWelcome = () => {
    dom.welcome.hidden = true;
  };

  const copyAction = (message, label = 'Copy') => {
    const button = el(
      'button',
      { type: 'button', class: 'msg-action', title: 'Copy message' },
      svgIcon(
        '<rect x="7" y="7" width="9" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H7" fill="none" stroke="currentColor" stroke-width="1.4"/>',
      ),
      label,
    );
    button.addEventListener('click', () => copyText(message.content));
    return button;
  };

  const statsText = (message) => {
    const parts = [];
    if (message.stopped) parts.push('stopped');
    if (Number.isFinite(message.ms)) parts.push(fmtDuration(message.ms));

    const usage = message.usage && typeof message.usage === 'object' ? message.usage : null;
    if (usage) {
      const tokens = usage.completion_tokens ?? usage.total_tokens;
      if (Number.isFinite(tokens)) parts.push(`${fmtCount(tokens)} tokens`);
      if (Number.isFinite(usage.cost_usd)) {
        const cost = fmtCost(usage.cost_usd);
        if (cost) parts.push(cost);
      }
    }
    if (!parts.length && message.content) parts.push(`${fmtCount(message.content.length)} chars`);
    return parts.join(' · ');
  };

  const setStats = (node, message) => {
    node.textContent = statsText(message);
  };

  const buildAssistantMessage = (message, options = {}) => {
    const streaming = options.streaming === true;
    const info = displayInfo(message.model);
    const article = el('article', { class: 'msg msg--assistant' });
    const avatar = el('div', { class: 'avatar', 'aria-hidden': 'true', text: 'M' });

    const main = el('div', { class: 'msg-main' });
    const meta = el('div', { class: 'msg-meta' });
    meta.append(el('span', { class: 'msg-author', text: message.modelName || info.name }));
    if (message.model) {
      meta.append(el('span', { class: 'msg-model', text: message.model, title: message.model }));
    }
    if (message.switched) {
      meta.append(el('span', { class: 'badge badge--switched', text: 'switched' }));
    }

    const reasoning = el('details', { class: 'reasoning' });
    reasoning.hidden = !message.reasoning;
    const reasoningSummary = el('summary', { text: 'Reasoning' });
    const reasoningBody = el('div', { class: 'reasoning-body', text: message.reasoning || '' });
    reasoning.append(reasoningSummary, reasoningBody);

    const contentEl = el('div', { class: 'msg-content' });
    contentEl.innerHTML = window.MartMarkdown.render(message.content || '');
    if (streaming) contentEl.classList.add('is-streaming');

    const actions = el('div', { class: 'msg-actions' });
    actions.append(copyAction(message));
    if (message.reasoning) {
      const reasoningCopy = el('button', {
        type: 'button',
        class: 'msg-action',
        title: 'Copy reasoning',
      });
      reasoningCopy.textContent = 'Copy reasoning';
      reasoningCopy.addEventListener('click', () => copyText(message.reasoning));
      actions.append(reasoningCopy);
    }

    const statsEl = el('div', { class: 'msg-stats' });

    main.append(meta, reasoning, contentEl, actions, statsEl);
    article.append(avatar, main);

    if (!streaming) {
      setStats(statsEl, message);
      if (message.reasoning) reasoning.open = false;
    } else {
      statsEl.textContent = 'Starting…';
    }

    return {
      article,
      contentEl,
      reasoningEl: reasoning,
      reasoningSummary,
      reasoningBody,
      actionsEl: actions,
      statsEl,
      metaEl: meta,
    };
  };

  const renderUserMessage = (content) => {
    const article = el('article', { class: 'msg msg--user' });
    article.append(el('div', { class: 'bubble', text: content }));
    dom.chat.append(article);
    return article;
  };

  const renderConversation = () => {
    dom.chat.replaceChildren();

    const messages = state.conversation.filter(
      (message) =>
        message.role === 'user' || (message.role === 'assistant' && message.content.trim()),
    );

    if (!messages.length) {
      showWelcome();
      requestAnimationFrame(() => {
        dom.chatArea.scrollTop = 0;
      });
      return;
    }

    hideWelcome();
    const fragment = document.createDocumentFragment();

    for (const message of messages) {
      if (message.role === 'user') {
        const article = el('article', { class: 'msg msg--user' });
        article.append(el('div', { class: 'bubble', text: message.content }));
        fragment.append(article);
      } else {
        fragment.append(buildAssistantMessage(message).article);
      }
    }

    dom.chat.append(fragment);
    requestAnimationFrame(() => scrollToBottom(true));
  };

  const describeError = (error) => {
    const status = error && error.status;
    if (status === 401) {
      return {
        title: 'API key rejected',
        body: error.message || 'MartLLM did not accept this key. Update it in Settings and try again.',
      };
    }
    if (status === 402) {
      return {
        title: 'Not enough credits',
        body: error.message || 'Your MartLLM balance is too low for this request. Top up and try again.',
      };
    }
    if (status === 403) {
      return { title: 'Request blocked', body: error.message || 'MartLLM refused this request.' };
    }
    if (status === 404) {
      return {
        title: 'Model or endpoint not found',
        body: error.message || 'That model ID could not be found. Pick another model and retry.',
      };
    }
    if (status === 429) {
      return {
        title: 'Rate limited',
        body: error.message || 'Too many requests. Wait a moment, then try again.',
      };
    }
    if (status === 413) {
      return {
        title: 'Conversation too large',
        body: 'This chat has grown past the request limit. Start a new chat or shorten your message.',
      };
    }
    if (status === 504) {
      return { title: 'Request timed out', body: error.message || 'MartLLM took too long to respond.' };
    }
    if (status >= 500) {
      return {
        title: 'MartLLM had a problem',
        body: error.message || 'The upstream service returned an error. Try again in a moment.',
      };
    }
    if (error && error.name === 'TypeError') {
      return {
        title: 'Can’t reach MartLLM',
        body: 'Check your internet connection and that api.martllm.com is reachable, then try again.',
      };
    }
    return {
      title: 'Something went wrong',
      body: (error && error.message) || 'The request failed unexpectedly. Please try again.',
    };
  };

  const renderErrorCard = (error, onRetry) => {
    const { title, body } = describeError(error);
    const article = el('article', { class: 'msg msg--error' });
    const box = el('div', { class: 'msg-error' });

    const heading = el('div', { class: 'msg-error-title' }, el('span', { text: '!' }), title);
    box.append(heading);

    if (body) box.append(el('div', { class: 'msg-error-body', text: body }));

    const rawParts = [];
    if (error && error.status) rawParts.push(`HTTP ${error.status}`);
    if (error && error.detail && error.detail !== body) rawParts.push(error.detail);
    if (rawParts.length) {
      const details = el('details');
      details.append(el('summary', { text: 'Technical details' }));
      details.append(el('pre', { text: rawParts.join('\n\n') }));
      box.append(details);
    }

    const actions = el('div', { class: 'msg-error-actions' });

    if (onRetry) {
      const retry = el('button', { type: 'button', class: 'retry-btn', text: 'Try again' });
      retry.addEventListener('click', () => {
        article.remove();
        onRetry();
      });
      actions.append(retry);
    }

    if (error && (error.status === 401 || error.status === 403)) {
      const keyButton = el('button', {
        type: 'button',
        class: 'retry-btn',
        text: 'Update key',
      });
      keyButton.addEventListener('click', () => openSettings(true));
      actions.append(keyButton);
    }

    if (actions.childElementCount) box.append(actions);

    article.append(box);
    dom.chat.append(article);
    scrollToBottom(true);
    return article;
  };

  const updateSendState = () => {
    const busy = state.streaming;
    dom.sendBtn.hidden = busy;
    dom.stopBtn.hidden = !busy;
    dom.stopBtn.disabled = false;
    dom.sendBtn.disabled = !dom.promptInput.value.trim();
  };

  const setStreaming = (streaming) => {
    state.streaming = streaming;
    updateSendState();
  };

  const autosize = () => {
    const input = dom.promptInput;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
  };

  const init = () => {
    document.addEventListener('click', (event) => {
      const button = event.target.closest('.copy-code');
      if (!button) return;
      const code = button.closest('.code-block')?.querySelector('pre code');
      if (!code) return;
      copyText(code.textContent);
      button.textContent = 'Copied';
      setTimeout(() => {
        button.textContent = 'Copy';
      }, 1200);
    });

    dom.promptInput.addEventListener('input', () => {
      autosize();
      updateSendState();
    });

    autosize();
    updateSendState();
  };

  window.Mart.chatUI = {
    init,
    copyText,
    isNearBottom,
    scrollToBottom,
    showWelcome,
    hideWelcome,
    renderConversation,
    renderUserMessage,
    buildAssistantMessage,
    renderErrorCard,
    statsText,
    setStats,
    describeError,
    updateSendState,
    setStreaming,
    autosize,
  };
})();
