'use strict';

(() => {
  const core = window.Mart.core;
  const models = window.Mart.models;
  const chatUI = window.Mart.chatUI;
  const chat = window.Mart.chat;

  const bindShortcuts = () => {
    document.addEventListener('keydown', (event) => {
      const modifier = event.metaKey || event.ctrlKey;
      if (!modifier) return;

      const key = event.key.toLowerCase();

      if (key === 'k' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        models.open();
        return;
      }

      if (key === 'o' && event.shiftKey && !event.altKey) {
        event.preventDefault();
        chat.newChat();
      }
    });
  };

  const boot = async () => {
    core.init();
    models.init();
    chatUI.init();
    chat.init();
    bindShortcuts();

    chatUI.renderConversation();

    if (window.matchMedia('(pointer: fine)').matches) {
      requestAnimationFrame(() => core.dom.promptInput.focus());
    }

    await Promise.allSettled([core.loadConfig(), models.load()]);
    core.updateModelUI();
    core.updateKeyUI();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
