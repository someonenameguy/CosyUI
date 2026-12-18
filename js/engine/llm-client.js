/**
 * CosyUI v2 - Universal LLM Client & Offline Mock Simulator
 * Supports: Offline Mock, OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama, and Custom OpenAI-Compatible APIs.
 */
import { globalEvents } from '../utils/event-bus.js';

export class UniversalLLMClient {
  constructor() {
    this.settings = {
      defaultProvider: 'mock',
      openAiKey: '',
      anthropicKey: '',
      geminiKey: '',
      openRouterKey: '',
      ollamaUrl: 'http://localhost:11434',
      customUrl: '',
      customApiKey: '',
      customModel: '',
      mockFallback: true
    };
    this.loadSettings();
  }

  loadSettings() {
    try {
      if (typeof localStorage === 'undefined') return;
      const saved = localStorage.getItem('cosyui_settings_v2') || localStorage.getItem('cosyui_settings');
      if (saved) {
        this.settings = { ...this.settings, ...JSON.parse(saved) };
      }
    } catch {}
  }

  saveSettings() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('cosyui_settings_v2', JSON.stringify(this.settings));
      }
      globalEvents.emit('toast', { type: 'success', message: 'API settings saved locally.' });
    } catch (err) {
      console.error('Failed to save settings:', err);
    }
  }

  /**
   * Mustache template interpolation with nested dot notation: {{player.name}}
   */
  renderTemplate(template, vars = {}) {
    if (!template) return '';
    return String(template).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, path) => {
      const parts = path.split('.');
      let curr = vars;
      for (const p of parts) {
        if (curr === null || curr === undefined) return '';
        curr = curr[p];
      }
      if (curr === undefined || curr === null) return '';
      return typeof curr === 'object' ? JSON.stringify(curr) : String(curr);
    });
  }

  /**
   * Resiliently extract JSON object or array from markdown code fences or raw LLM text
   */
  extractJSON(text) {
    if (!text || typeof text !== 'string') return null;

    // 1. Try fenced ```json ... ```
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch) {
      try {
        return JSON.parse(fenceMatch[1].trim());
      } catch {}
    }

    // 2. Try direct parse
    const trimmed = text.trim();
    try {
      return JSON.parse(trimmed);
    } catch {}

    // 3. Try finding outermost { ... } or [ ... ]
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      } catch {}
    }

    const firstBracket = trimmed.indexOf('[');
    const lastBracket = trimmed.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      try {
        return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1));
      } catch {}
    }

    return null;
  }

  /**
   * Universal Completion with streaming, history messages, and AbortSignal support
   */
  async complete(options = {}) {
    const provider = options.provider === 'default' || !options.provider
      ? (this.settings.defaultProvider || 'mock')
      : options.provider;

    const normalized = {
      ...options,
      provider,
      prompt: options.prompt || '',
      systemPrompt: options.systemPrompt || 'You are a helpful AI assistant in an interactive CosyUI workflow.',
      temperature: options.temperature !== undefined ? Number(options.temperature) : 0.7,
      history: Array.isArray(options.history) ? options.history : [],
      onToken: options.onToken || (() => {}),
      signal: options.signal
    };

    try {
      switch (provider) {
        case 'mock':
          return await this.simulateMockLLM(normalized);
        case 'openai':
          return await this.callOpenAICompatible({
            ...normalized,
            endpoint: 'https://api.openai.com/v1/chat/completions',
            apiKey: normalized.apiKey || this.settings.openAiKey,
            model: normalized.model || 'gpt-4o-mini',
            providerName: 'OpenAI'
          });
        case 'openrouter':
          return await this.callOpenAICompatible({
            ...normalized,
            endpoint: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: normalized.apiKey || this.settings.openRouterKey,
            model: normalized.model || 'meta-llama/llama-3.3-70b-instruct',
            providerName: 'OpenRouter'
          });
        case 'custom': {
          const base = (normalized.customUrl || this.settings.customUrl || '').replace(/\/+$/, '');
          if (!base) throw new Error('Custom API Endpoint URL is not configured in Settings.');
          const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
          return await this.callOpenAICompatible({
            ...normalized,
            endpoint,
            apiKey: normalized.apiKey || this.settings.customApiKey,
            model: normalized.model || this.settings.customModel || 'local-model',
            providerName: 'Custom API',
            allowEmptyKey: true
          });
        }
        case 'anthropic':
          return await this.callAnthropic(normalized);
        case 'gemini':
          return await this.callGemini(normalized);
        case 'ollama':
          return await this.callOllama(normalized);
        default:
          return await this.simulateMockLLM(normalized);
      }
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      console.warn(`[LLMClient] Provider "${provider}" failed:`, err.message);
      if (this.settings.mockFallback && provider !== 'mock') {
        globalEvents.emit('toast', {
          type: 'warning',
          message: `${provider} unavailable (${err.message}). Fell back to Offline Mock Simulator.`
        });
        return await this.simulateMockLLM(normalized);
      }
      throw err;
    }
  }

  /**
   * Context-aware Offline Mock Simulator with realistic token streaming
   */
  async simulateMockLLM(options = {}) {
    const rawPrompt = String(options.prompt || '');
    const prompt = rawPrompt.toLowerCase();
    const system = String(options.systemPrompt || '').toLowerCase();
    const onToken = options.onToken || (() => {});
    const signal = options.signal;

    let generatedText = '';

    if (system.includes('json') || prompt.includes('return json')) {
      generatedText = JSON.stringify({
        narrative: 'The ancient runes shimmer as you channel your energy, revealing a hidden passage beneath the altar.',
        hp_delta: -5,
        gold_delta: 25,
        choices: ['Enter the hidden passage', 'Inspect the glowing runes', 'Rest and recover']
      }, null, 2);
    } else if (system.includes('sci_fi') || system.includes('ship') || system.includes('derelict') || prompt.includes('hull') || prompt.includes('reactor')) {
      generatedText = `### [SHIP CORE // TELEMETRY LOG]\n\nCommand acknowledged: **"${rawPrompt.slice(0, 80)}"**\n\n- **Reactor Output**: 84% nominal\n- **Hull Integrity**: Micro-fractures detected in Sector 4B\n- **Proximity Alert**: Unidentified beacon transmitting on encrypted sub-band.\n\n*Awaiting Captain's next directive.*`;
    } else if (system.includes('rpg') || system.includes('dungeon') || prompt.includes('roll') || prompt.includes('dice') || prompt.includes('attack') || prompt.includes('altar')) {
      const diceMatch = rawPrompt.match(/=\s*(\d+)/) || rawPrompt.match(/roll(?:ed)?\s*[:=]\s*(\d+)/i) || rawPrompt.match(/result\s*[:=]\s*(\d+)/i);
      const rollVal = diceMatch ? parseInt(diceMatch[1], 10) : 14;

      if (rollVal >= 18) {
        generatedText = `### Critical Success (Roll: ${rollVal})\n\nYour decisive move overwhelms the shadowed guardian! A burst of amber light illuminates the chamber, revealing an **Ancient Vault Key** and a pouch of gleaming coins.\n\n*The deeper sanctum stands open before you. What is your next action?*`;
      } else if (rollVal >= 10) {
        generatedText = `### Success (Roll: ${rollVal})\n\nYou execute your action with steady precision. The dust settles across the ancient flagstones as you gain the upper hand, though distant echoes hint that you are not alone.\n\n*Choose your next step carefully.*`;
      } else {
        generatedText = `### Complication (Roll: ${rollVal})\n\nA loose stone betrays your footing! The chamber's ward flares with cold energy, grazing you before you can roll clear.\n\n*You catch your breath and assess your options.*`;
      }
    } else if (/\b(debate_pro|advocate)\b/.test(system)) {
      generatedText = `**Advocate's Case:**\n\nModular visual workflows democratize AI engineering. By exposing prompts, memory, and control flow as inspectable nodes, creators can iterate 5x faster and audit every decision step without hidden black-box scripts.`;
    } else if (/\b(debate_con|skeptic|critic)\b/.test(system)) {
      generatedText = `**Skeptic's Counterpoint:**\n\nVisual graphs shine for prototyping, yet poorly structured graphs can turn into spaghetti quickly unless paired with clean modularity, deterministic state guards, and strict schema validation.`;
    } else if (/\b(debate|moderator)\b/.test(system)) {
      generatedText = `**Moderator Synthesis:**\n\nBoth sides highlight an essential balance: visual node orchestration unlocks rapid creativity for games and workflows, while clear data contracts and state machines keep complex systems maintainable.`;
    } else if (system.includes('support') || prompt.includes('refund') || prompt.includes('help') || prompt.includes('ticket')) {
      generatedText = `Hello! I've reviewed your request regarding **"${rawPrompt.slice(0, 80)}"**.\n\n- Your case has been categorized and prioritized.\n- Automated account checks completed with no blockers.\n\nWould you like me to proceed with the resolution now?`;
    } else {
      generatedText = `**CosyUI Mock Response**\n\nProcessed your input: *"${rawPrompt.slice(0, 140)}"*\n\nEverything in your node pipeline executed cleanly. Open **Settings** in the top bar to connect OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama, or any Custom OpenAI-compatible API!`;
    }

    const tokens = generatedText.split(/(\s+)/);
    let fullOutput = '';
    for (const token of tokens) {
      if (signal?.aborted) {
        const err = new Error('Execution aborted');
        err.name = 'AbortError';
        throw err;
      }
      fullOutput += token;
      onToken(token, fullOutput);
      await new Promise(r => setTimeout(r, 8 + Math.random() * 14));
    }

    return fullOutput;
  }

  /**
   * OpenAI / OpenRouter / Custom OpenAI-Compatible API
   */
  async callOpenAICompatible(options) {
    if (!options.apiKey && !options.allowEmptyKey) {
      throw new Error(`${options.providerName} API Key is missing. Configure it in Settings.`);
    }

    const messages = [];
    if (options.systemPrompt) {
      messages.push({ role: 'system', content: options.systemPrompt });
    }
    for (const h of options.history || []) {
      messages.push({ role: h.role, content: h.content });
    }
    messages.push({ role: 'user', content: options.prompt });

    const headers = { 'Content-Type': 'application/json' };
    if (options.apiKey) headers['Authorization'] = `Bearer ${options.apiKey}`;

    const res = await fetch(options.endpoint, {
      method: 'POST',
      headers,
      signal: options.signal,
      body: JSON.stringify({
        model: options.model,
        messages,
        temperature: options.temperature,
        stream: Boolean(options.onToken)
      })
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`${options.providerName} HTTP ${res.status}: ${errBody.slice(0, 200)}`);
    }

    if (options.onToken && res.body) {
      return await this.consumeSSE(res, (data) => data.choices?.[0]?.delta?.content || '', options.onToken);
    }
    const json = await res.json();
    return json.choices?.[0]?.message?.content || '';
  }

  /**
   * Anthropic Messages API
   */
  async callAnthropic(options) {
    const apiKey = options.apiKey || this.settings.anthropicKey;
    if (!apiKey) throw new Error('Anthropic API Key is missing. Configure it in Settings.');

    const messages = [
      ...(options.history || []).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
      { role: 'user', content: options.prompt }
    ];

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'dangerously-allow-browser': 'true'
      },
      body: JSON.stringify({
        model: options.model || 'claude-3-5-sonnet-20241022',
        system: options.systemPrompt,
        messages,
        max_tokens: options.maxTokens || 1024,
        temperature: options.temperature,
        stream: Boolean(options.onToken)
      })
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Anthropic HTTP ${res.status}: ${errBody.slice(0, 200)}`);
    }

    if (options.onToken && res.body) {
      return await this.consumeSSE(
        res,
        (data) => (data.type === 'content_block_delta' ? data.delta?.text || '' : ''),
        options.onToken
      );
    }
    const json = await res.json();
    return json.content?.[0]?.text || '';
  }

  /**
   * Google Gemini API (generateContent / streamGenerateContent)
   */
  async callGemini(options) {
    const apiKey = options.apiKey || this.settings.geminiKey;
    if (!apiKey) throw new Error('Gemini API Key is missing. Configure it in Settings.');

    const model = options.model || 'gemini-2.0-flash';
    const contents = [
      ...(options.history || []).map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      })),
      { role: 'user', parts: [{ text: options.prompt }] }
    ];

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: options.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: options.systemPrompt ? { parts: [{ text: options.systemPrompt }] } : undefined,
        contents,
        generationConfig: { temperature: options.temperature }
      })
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Gemini HTTP ${res.status}: ${errBody.slice(0, 200)}`);
    }

    if (options.onToken && res.body) {
      return await this.consumeSSE(
        res,
        (data) => data.candidates?.[0]?.content?.parts?.[0]?.text || '',
        options.onToken
      );
    }
    const json = await res.json();
    return json.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  /**
   * Ollama Local API
   */
  async callOllama(options) {
    const baseUrl = (options.ollamaUrl || this.settings.ollamaUrl || 'http://localhost:11434').replace(/\/+$/, '');
    const messages = [
      { role: 'system', content: options.systemPrompt },
      ...(options.history || []),
      { role: 'user', content: options.prompt }
    ];

    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      signal: options.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.model || 'llama3.2',
        messages,
        stream: Boolean(options.onToken),
        options: { temperature: options.temperature }
      })
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Ollama HTTP ${res.status}: ${errBody.slice(0, 200)}`);
    }

    if (options.onToken && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let full = '';
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const parsed = JSON.parse(line);
            const chunk = parsed.message?.content || '';
            if (chunk) {
              full += chunk;
              options.onToken(chunk, full);
            }
          } catch {}
        }
      }
      return full;
    }

    const json = await res.json();
    return json.message?.content || '';
  }

  /**
   * Shared Server-Sent Events (SSE) stream reader
   */
  async consumeSSE(response, extractChunk, onToken) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let full = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          const chunk = extractChunk(parsed);
          if (chunk) {
            full += chunk;
            onToken(chunk, full);
          }
        } catch {}
      }
    }
    return full;
  }
}
