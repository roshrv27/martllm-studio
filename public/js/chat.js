'use strict';

window.Mart = window.Mart || {};

(() => {
  const {
    state,
    dom,
    STORE,
    FALLBACK_MODEL,
    displayInfo,
    hasKey,
    openSettings,
    saveChat,
    toast,
    fmtCount,
    fmtDuration,
  } = window.Mart.core;

  const UI = window.Mart.chatUI;

  const API_BASE = (
    (window.MART_CONFIG && window.MART_CONFIG.apiBase) ||
    'https://api.martllm.com/v1'
  ).replace(/\/+$/, '');
  const CHAT_URL = `${API_BASE}/chat/completions`;

  const buildMessages = () => {
    const messages = [];
    const systemPrompt = (state.settings.systemPrompt || '').trim();
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });

    for (const message of state.conversation) {
      if (message.role !== 'user' && message.role !== 'assistant') continue;
      if (!message.content || !message.content.trim()) continue;
      messages.push({ role: message.role, content: message.content });
    }
    return messages;
  };

  const makeApiError = (message, status, detail) => {
    const error = new Error(message);
    error.name = 'ApiError';
    if (status) error.status = status;
    if (detail) error.detail = detail;
    return error;
  };

  const readErrorResponse = async (response) => {
    let text = '';
    let payload = null;
    try {
      text = await response.text();
      try {
        payload = JSON.parse(text);
      } catch {
        /* plain text */
      }
    } catch {
      /* ignore */
    }

    const message =
      (payload && payload.error && (payload.error.message || payload.error)) ||
      (payload && payload.message) ||
      `Request failed (HTTP ${response.status})`;

    return makeApiError(
      typeof message === 'string' ? message : `Request failed (HTTP ${response.status})`,
      response.status,
      text && text !== message ? text.slice(0, 4000) : '',
    );
  };

  const joinParts = (value) => {
    if (Array.isArray(value)) {
      return value
        .map((part) => (part && (part.text || part.content)) || '')
        .join('');
    }
    return typeof value === 'string' ? value : '';
  };

  const requestChat = async ({ model, messages, signal, onDelta, onReasoning, onUsage }) => {
    const basePayload = {
      model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    };
    if (state.settings.temperature !== null) basePayload.temperature = state.settings.temperature;
    if (state.settings.maxTokens !== null) basePayload.max_tokens = state.settings.maxTokens;

    const headers = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    };
    if (state.key) headers.Authorization = `Bearer ${state.key}`;

    const send = (body) =>
      fetch(CHAT_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
        credentials: 'omit',
      });

    let response = await send(basePayload);

    // Some OpenAI-compatible backends reject stream_options. Retry once
    // without it rather than failing over a usage-reporting nicety.
    if (!response.ok && (response.status === 400 || response.status === 422)) {
      try {
        await response.text();
      } catch {
        /* ignore */
      }
      const retryPayload = { ...basePayload };
      delete retryPayload.stream_options;
      response = await send(retryPayload);
    }

    if (!response.ok) throw await readErrorResponse(response);

    const contentType = response.headers.get('content-type') || '';

    if (!contentType.includes('text/event-stream')) {
      const json = await response.json();
      if (json && json.error) {
        const message =
          typeof json.error === 'string' ? json.error : json.error.message || 'Request failed';
        throw makeApiError(message, response.status);
      }
      if (json && json.usage) onUsage?.(json.usage);
      const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
      const message = choice && choice.message ? choice.message : null;
      if (message) {
        const reasoning = joinParts(message.reasoning_content ?? message.reasoning);
        if (reasoning) onReasoning?.(reasoning);
        const content = joinParts(message.content);
        if (content) onDelta?.(content);
      }
      return;
    }

    if (!response.body) throw makeApiError('MartLLM returned an empty response stream.');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handleEvent = (raw) => {
      const data = raw
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');

      if (!data || data === '[DONE]') return;

      let json;
      try {
        json = JSON.parse(data);
      } catch {
        return;
      }

      if (json.error) {
        const message =
          typeof json.error === 'string' ? json.error : json.error.message || 'Stream failed';
        throw makeApiError(message, 502);
      }

      if (json.usage) onUsage?.(json.usage);

      const choice = Array.isArray(json.choices) ? json.choices[0] : null;
      if (!choice) return;
      const delta = choice.delta || choice.message || {};

      const reasoning = joinParts(delta.reasoning_content ?? delta.reasoning);
      if (reasoning) onReasoning?.(reasoning);

      const content = joinParts(delta.content);
      if (content) onDelta?.(content);
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          handleEvent(raw);
          boundary = buffer.indexOf('\n\n');
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleEvent(buffer);
    } catch (error) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      throw error;
    } finally {
      try {
        reader.releaseLock();
      } catch {
        /* ignore */
      }
    }
  };

  const submitPrompt = (raw) => {
    if (state.streaming) return;
    const text = String(raw || '').trim();
    if (!text) return;

    if (!hasKey()) {
      openSettings(true);
      toast('Add your MartLLM API key to start chatting.');
      return;
    }

    state.conversation.push({ role: 'user', content: text });
    UI.hideWelcome();
    UI.renderUserMessage(text);
    saveChat();

    dom.promptInput.value = '';
    UI.autosize();
    UI.updateSendState();
    UI.scrollToBottom(true);
    generateReply();
  };

  const generateReply = async () => {
    if (state.streaming) return;
    if (!hasKey()) {
      openSettings(true);
      toast('Add your MartLLM API key to start chatting.');
      return;
    }

    const last = state.conversation[state.conversation.length - 1];
    if (!last || last.role !== 'user') return;

    for (const node of dom.chat.querySelectorAll('.msg--error')) node.remove();

    const runId = ++state.runId;
    const model = state.model || FALLBACK_MODEL;
    const info = displayInfo(model);
    const previousAssistant = [...state.conversation]
      .reverse()
      .find((message) => message.role === 'assistant' && message.content.trim());

    const assistant = {
      role: 'assistant',
      content: '',
      reasoning: '',
      model,
      modelName: info.name,
      usage: null,
      ms: null,
      stopped: false,
      switched: Boolean(previousAssistant && previousAssistant.model && previousAssistant.model !== model),
    };

    const messages = buildMessages();
    state.conversation.push(assistant);

    const ui = UI.buildAssistantMessage(assistant, { streaming: true });
    dom.chat.append(ui.article);
    UI.hideWelcome();
    UI.setStreaming(true);
    UI.scrollToBottom(true);

    const controller = new AbortController();
    state.controller = controller;
    state.stopRequested = false;

    const startedAt = performance.now();
    let rafId = 0;
    let contentStarted = false;

    const ticker = setInterval(() => {
      if (state.runId !== runId) return;
      const elapsed = performance.now() - startedAt;
      let text = `${fmtDuration(elapsed)} · starting…`;
      if (assistant.content) text = `${fmtDuration(elapsed)} · ${fmtCount(assistant.content.length)} chars`;
      else if (assistant.reasoning) text = `${fmtDuration(elapsed)} · thinking…`;
      ui.statsEl.textContent = text;
    }, 150);

    const scheduleRender = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const stick = UI.isNearBottom();
        ui.contentEl.innerHTML = window.MartMarkdown.render(assistant.content);
        if (assistant.reasoning) {
          ui.reasoningEl.hidden = false;
          ui.reasoningBody.textContent = assistant.reasoning;
        }
        if (stick) UI.scrollToBottom(true);
      });
    };

    const finishAssistant = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      ui.contentEl.innerHTML = window.MartMarkdown.render(assistant.content);
      ui.contentEl.classList.remove('is-streaming');
      if (assistant.reasoning) {
        ui.reasoningEl.hidden = false;
        ui.reasoningBody.textContent = assistant.reasoning;
        ui.reasoningSummary.textContent = 'Reasoning';
        ui.reasoningEl.open = false;
      }
      UI.setStats(ui.statsEl, assistant);
    };

    try {
      await requestChat({
        model,
        messages,
        signal: controller.signal,
        onDelta: (text) => {
          assistant.content += text;
          if (!contentStarted) {
            contentStarted = true;
            if (assistant.reasoning) {
              ui.reasoningSummary.textContent = 'Reasoning';
              ui.reasoningEl.open = false;
            }
          }
          scheduleRender();
        },
        onReasoning: (text) => {
          assistant.reasoning += text;
          ui.reasoningEl.hidden = false;
          ui.reasoningBody.textContent = assistant.reasoning;
          if (!assistant.content) {
            ui.reasoningSummary.textContent = 'Thinking…';
            ui.reasoningEl.open = true;
          }
          if (UI.isNearBottom()) UI.scrollToBottom(true);
        },
        onUsage: (usage) => {
          assistant.usage = usage;
        },
      });

      if (state.runId !== runId) return;

      if (!assistant.content.trim()) {
        throw new Error('The model returned an empty response.');
      }

      assistant.ms = performance.now() - startedAt;
      finishAssistant();
      saveChat();
      UI.scrollToBottom();
    } catch (error) {
      if (state.runId !== runId) return;

      const aborted = error && error.name === 'AbortError';
      const elapsed = performance.now() - startedAt;

      if (aborted) {
        if (assistant.content.trim()) {
          assistant.ms = elapsed;
          assistant.stopped = true;
          finishAssistant();
          saveChat();
          UI.scrollToBottom();
          toast('Response stopped');
        } else {
          const index = state.conversation.indexOf(assistant);
          if (index !== -1) state.conversation.splice(index, 1);
          ui.article.remove();
          saveChat();
          toast('Stopped before the model replied');
        }
      } else {
        const index = state.conversation.indexOf(assistant);
        if (index !== -1) state.conversation.splice(index, 1);
        ui.article.remove();
        saveChat();
        UI.renderErrorCard(error, () => {
          generateReply();
        });
      }
    } finally {
      clearInterval(ticker);
      if (rafId) cancelAnimationFrame(rafId);

      if (state.runId !== runId) return;

      state.controller = null;
      state.stopRequested = false;
      UI.setStreaming(false);
      if (dom.promptInput.offsetParent !== null) dom.promptInput.focus();
    }
  };

  const stopGeneration = () => {
    if (!state.streaming) return;
    state.stopRequested = true;
    dom.stopBtn.disabled = true;
    if (state.controller) state.controller.abort();
  };

  const newChat = () => {
    const hadMessages = state.conversation.length > 0;

    if (state.streaming) {
      state.runId += 1;
      if (state.controller) state.controller.abort();
    }
    state.controller = null;
    state.stopRequested = false;
    state.conversation = [];

    try {
      localStorage.removeItem(STORE.chat);
    } catch {
      /* ignore */
    }

    UI.setStreaming(false);
    UI.renderConversation();
    dom.promptInput.value = '';
    UI.autosize();
    UI.updateSendState();
    dom.promptInput.focus();
    toast(hadMessages ? 'New chat started' : 'Ready when you are');
  };

  const init = () => {
    dom.composerForm.addEventListener('submit', (event) => {
      event.preventDefault();
      submitPrompt(dom.promptInput.value);
    });

    dom.promptInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!state.streaming) submitPrompt(dom.promptInput.value);
      }
    });

    dom.stopBtn.addEventListener('click', stopGeneration);
    dom.newChatBtn.addEventListener('click', newChat);

    const suggestions = document.querySelector('.suggestions');
    if (suggestions) {
      suggestions.addEventListener('click', (event) => {
        const button = event.target.closest('[data-prompt]');
        if (!button) return;
        submitPrompt(button.dataset.prompt);
      });
    }

    window.addEventListener('beforeunload', saveChat);
  };

  window.Mart.chat = {
    init,
    submitPrompt,
    generateReply,
    stopGeneration,
    newChat,
    buildMessages,
    requestChat,
  };
})();
