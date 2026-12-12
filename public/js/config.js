'use strict';

/*
 * Public runtime configuration. This file ships to the browser, so never put
 * secrets here. Every visitor supplies their own MartLLM API key in the UI.
 */
window.MART_CONFIG = {
  apiBase: 'https://api.martllm.com/v1',
  defaultModel: 'deepseek/deepseek-v4.1-flash-1017',
};
