/**
 * CosyUI v2 - Universal LLM & Decision Model Client + Offline Mock Simulators
 * Supports: Offline Mock, OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama, Custom OpenAI-Compatible APIs,
 * plus System One Decision Models (Google gemini-decision-2/1, OpenRouter Decisions, and Featherless/Self-Hosted simple-jev).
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
      defaultDecisionProvider: 'mock',
      defaultDecisionModel: '',
      simpleJevUrl: 'https://api.featherless.ai/v1/classifier',
      simpleJevApiKey: '',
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
    if (/^gemini-decision-/i.test(model)) {
      throw new Error(`"${model}" is a Decisions API model (0 output tokens). Use a Decision Model or Decision Router node instead.`);
    }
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

  // =========================================================================
  // DECISION MODELS (System One: gemini-decision-2, OpenRouter, Simple Jev)
  // =========================================================================

  /**
   * Default decision model ID per decision provider
   */
  getDefaultDecisionModel(provider) {
    switch (provider) {
      case 'gemini_decision':
        return 'gemini-decision-2';
      case 'openrouter_decision':
        return 'google/gemini-decision-2';
      case 'simple_jev_demo':
      case 'simple_jev':
        return 'featherless-ai/Qwen3.6-35B-A3B-classifier';
      case 'mock':
      default:
        return 'mock-decision';
    }
  }

  /**
   * Normalize a Simple Jev classifier endpoint URL
   */
  resolveSimpleJevEndpoint(rawUrl) {
    const cleaned = String(rawUrl || 'https://api.featherless.ai/v1/classifier').trim().replace(/\/+$/, '');
    if (!cleaned) return 'https://api.featherless.ai/v1/classifier';
    if (cleaned.endsWith('/classifier') || cleaned.endsWith('/systemone')) return cleaned;
    if (cleaned.endsWith('/v1')) return `${cleaned}/classifier`;
    return `${cleaned}/v1/classifier`;
  }

  /**
   * Parse human-friendly or JSON criteria input for noul / choice / score / batch questions
   */
  parseDecisionCriteria(questionType, rawCriteria) {
    if (rawCriteria === undefined || rawCriteria === null) return undefined;

    if (typeof rawCriteria === 'object') {
      return rawCriteria;
    }

    const trimmed = String(rawCriteria).trim();
    if (!trimmed) return undefined;

    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed);
      } catch {}
    }

    if (questionType === 'batch') {
      return this.extractJSON(trimmed) || undefined;
    }

    if (questionType === 'score') {
      const lines = trimmed.includes('\n')
        ? trimmed.split(/\r?\n/)
        : trimmed.split(',');
      const levels = lines.map(s => s.trim()).filter(Boolean);
      return levels.length > 0 ? levels : undefined;
    }

    if (questionType === 'choice') {
      const lines = trimmed.includes('\n')
        ? trimmed.split(/\r?\n/)
        : trimmed.split(',');
      const map = {};
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        const colonIdx = line.indexOf(':');
        if (colonIdx > 0) {
          const key = line.slice(0, colonIdx).trim();
          const desc = line.slice(colonIdx + 1).trim();
          if (key) map[key] = desc;
        } else {
          map[line] = '';
        }
      }
      return Object.keys(map).length > 0 ? map : undefined;
    }

    if (questionType === 'noul') {
      const lines = trimmed.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const out = {};
      for (const line of lines) {
        const m = /^(true|yes|true_description|false|no|false_description)\s*[:=]\s*(.+)$/i.exec(line);
        if (m) {
          const k = m[1].toLowerCase();
          if (k === 'true' || k === 'yes' || k === 'true_description') {
            out.true = m[2].trim();
          } else {
            out.false = m[2].trim();
          }
        }
      }
      return Object.keys(out).length > 0 ? out : undefined;
    }

    return undefined;
  }

  /**
   * Format a canonical questions map to match each provider's exact wire schema
   */
  formatQuestionsForProvider(questions, provider) {
    if (!questions || typeof questions !== 'object' || Object.keys(questions).length === 0) {
      throw new Error('At least one decision question is required.');
    }

    const formatted = {};
    for (const [rawKey, q] of Object.entries(questions)) {
      if (!q || typeof q !== 'object') continue;
      const safeKey = String(rawKey || 'decision').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'decision';
      const qType = q.type === 'predicate' ? 'noul' : String(q.type || 'noul').toLowerCase();
      const instructions = String(q.instructions || '').trim() || 'Evaluate the provided input.';

      if (qType === 'noul') {
        const entry = { type: 'noul', instructions };
        if (q.criteria && typeof q.criteria === 'object' && !Array.isArray(q.criteria)) {
          const trueDesc = q.criteria.true_description ?? q.criteria.true ?? q.criteria.yes;
          const falseDesc = q.criteria.false_description ?? q.criteria.false ?? q.criteria.no;
          if (provider === 'gemini_decision') {
            const c = {};
            if (trueDesc) c.true_description = String(trueDesc);
            if (falseDesc) c.false_description = String(falseDesc);
            if (Object.keys(c).length > 0) entry.criteria = c;
          } else {
            const c = {};
            if (trueDesc) c.true = String(trueDesc);
            if (falseDesc) c.false = String(falseDesc);
            if (Object.keys(c).length > 0) entry.criteria = c;
          }
        }
        formatted[safeKey] = entry;
      } else if (qType === 'choice') {
        const rawCriteria = q.criteria && typeof q.criteria === 'object' && !Array.isArray(q.criteria)
          ? q.criteria
          : {};
        const entries = Object.entries(rawCriteria);
        if (entries.length < 2) {
          throw new Error(`Choice question "${safeKey}" requires at least 2 options in criteria.`);
        }
        const criteria = {};
        for (const [optKey, optDesc] of entries) {
          const cleanOpt = String(optKey).trim();
          if (!cleanOpt) continue;
          const descStr = optDesc === null || optDesc === undefined ? '' : String(optDesc).trim();
          if (provider === 'simple_jev' || provider === 'simple_jev_demo') {
            criteria[cleanOpt] = descStr || null;
          } else {
            criteria[cleanOpt] = descStr;
          }
        }
        formatted[safeKey] = { type: 'choice', instructions, criteria };
      } else if (qType === 'score') {
        const levels = Array.isArray(q.criteria) ? q.criteria.map(v => String(v).trim()).filter(Boolean) : [];
        if (levels.length < 2) {
          throw new Error(`Score question "${safeKey}" requires at least 2 ordered rubric levels in criteria.`);
        }
        formatted[safeKey] = { type: 'score', instructions, criteria: levels };
      } else {
        formatted[safeKey] = { ...q, instructions };
      }
    }

    if (Object.keys(formatted).length === 0) {
      throw new Error('No valid decision questions were constructed.');
    }
    return formatted;
  }

  /**
   * Normalize answers across Gemini Decisions, OpenRouter Decisions, Simple Jev, and Mock
   * Preserves full [0, 1] noul range (Gemini Decision 2) and derives confidence if omitted (Simple Jev noul).
   */
  normalizeDecisionResponse(raw, provider, fallbackModel, questions = {}) {
    const rawAnswers = raw?.answers || {};
    const answers = {};

    for (const [qId, ans] of Object.entries(rawAnswers)) {
      if (!ans || typeof ans !== 'object') continue;
      const inferredType = ans.type || (ans.noul !== undefined ? 'noul' : ans.choice !== undefined ? 'choice' : ans.score !== undefined ? 'score' : 'unknown');

      if (inferredType === 'noul') {
        const prob = Number(ans.noul);
        const noul = Number.isFinite(prob) ? Math.max(0, Math.min(1, prob)) : 0.5;
        const conf = Number.isFinite(Number(ans.confidence))
          ? Math.max(0, Math.min(1, Number(ans.confidence)))
          : Math.max(noul, 1 - noul);
        answers[qId] = {
          type: 'noul',
          noul,
          confidence: conf,
          probabilities: { true: noul, false: Number((1 - noul).toFixed(6)) }
        };
      } else if (inferredType === 'choice') {
        const probabilities = ans.probabilities && typeof ans.probabilities === 'object' ? ans.probabilities : {};
        let choice = ans.choice !== undefined && ans.choice !== null ? String(ans.choice) : '';
        if (!choice && Object.keys(probabilities).length > 0) {
          choice = Object.entries(probabilities).sort((a, b) => Number(b[1]) - Number(a[1]))[0][0];
        }
        const topProb = probabilities[choice] !== undefined
          ? Number(probabilities[choice])
          : (Object.keys(probabilities).length > 0 ? Math.max(...Object.values(probabilities).map(Number)) : 1);
        const conf = Number.isFinite(Number(ans.confidence))
          ? Math.max(0, Math.min(1, Number(ans.confidence)))
          : (Number.isFinite(topProb) ? topProb : 1);
        answers[qId] = {
          type: 'choice',
          choice,
          confidence: conf,
          probabilities
        };
      } else if (inferredType === 'score') {
        const score = Number.isFinite(Number(ans.score)) ? Number(ans.score) : 0;
        const probabilities = ans.probabilities && typeof ans.probabilities === 'object' ? ans.probabilities : {};
        let legend = ans.legend && typeof ans.legend === 'object' ? ans.legend : null;
        if (!legend && Array.isArray(questions[qId]?.criteria)) {
          legend = {};
          questions[qId].criteria.forEach((lvl, idx) => { legend[String(idx)] = lvl; });
        }
        const topProb = Object.keys(probabilities).length > 0
          ? Math.max(...Object.values(probabilities).map(Number))
          : 1;
        const conf = Number.isFinite(Number(ans.confidence))
          ? Math.max(0, Math.min(1, Number(ans.confidence)))
          : (Number.isFinite(topProb) ? topProb : 1);
        answers[qId] = {
          type: 'score',
          score,
          confidence: conf,
          probabilities,
          legend: legend || {}
        };
      } else {
        answers[qId] = ans;
      }
    }

    return {
      provider,
      model: raw?.model || fallbackModel,
      answers,
      usage: raw?.usage || { input_tokens: 0, output_tokens: 0 }
    };
  }

  /**
   * Universal Decision Model entrypoint
   * Evaluates typed noul / choice / score questions with zero generated text tokens.
   */
  async decide(options = {}) {
    const usesGlobalProvider = !options.provider || options.provider === 'default';
    const provider = usesGlobalProvider
      ? (this.settings.defaultDecisionProvider || 'mock')
      : options.provider;

    const explicitModel = options.model && String(options.model).trim();
    const globalModel = usesGlobalProvider && this.settings.defaultDecisionModel
      ? String(this.settings.defaultDecisionModel).trim()
      : '';
    const model = explicitModel || globalModel || this.getDefaultDecisionModel(provider);

    const rawState = options.state !== undefined ? options.state : options.input;
    const state = rawState === undefined || rawState === null || rawState === ''
      ? 'No input provided.'
      : rawState;

    const normalized = {
      ...options,
      provider,
      model,
      state,
      questions: options.questions || {},
      signal: options.signal
    };

    try {
      switch (provider) {
        case 'mock':
          return await this.simulateMockDecision(normalized);
        case 'gemini_decision':
          return await this.callGeminiDecision(normalized);
        case 'openrouter_decision':
          return await this.callOpenRouterDecision(normalized);
        case 'simple_jev_demo':
          return await this.callSimpleJev({
            ...normalized,
            endpoint: 'https://simple-jev-demo-api.featherless.ai/v1/classifier',
            isDemo: true
          });
        case 'simple_jev':
          return await this.callSimpleJev({
            ...normalized,
            endpoint: this.resolveSimpleJevEndpoint(options.simpleJevUrl || this.settings.simpleJevUrl),
            apiKey: options.apiKey || this.settings.simpleJevApiKey,
            isDemo: false
          });
        default:
          return await this.simulateMockDecision(normalized);
      }
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      console.warn(`[LLMClient] Decision provider "${provider}" failed:`, err.message);
      if (this.settings.mockFallback && !options.noFallback && provider !== 'mock') {
        globalEvents.emit('toast', {
          type: 'warning',
          message: `Decision provider "${provider}" unavailable (${err.message}). Fell back to Offline Mock Decision.`
        });
        return await this.simulateMockDecision(normalized);
      }
      throw err;
    }
  }

  /**
   * Google Gemini Decisions API (POST /v1beta/decisions)
   * Supports gemini-decision-2 and gemini-decision-1 (0 output tokens, up to 1,000 questions).
   */
  async callGeminiDecision(options) {
    const apiKey = options.apiKey || this.settings.geminiKey;
    if (!apiKey) {
      throw new Error('Google Gemini API Key is missing. Configure it in Settings.');
    }

    const model = options.model || 'gemini-decision-2';
    const questions = this.formatQuestionsForProvider(options.questions, 'gemini_decision');
    const input = typeof options.state === 'string' || Array.isArray(options.state)
      ? options.state
      : JSON.stringify(options.state);

    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/decisions', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({ model, input, questions })
    });

    if (!res.ok) {
      const errText = await res.text();
      let msg = errText.slice(0, 220);
      try {
        const parsed = JSON.parse(errText);
        if (parsed.error?.message) msg = parsed.error.message;
      } catch {}
      throw new Error(`Gemini Decisions HTTP ${res.status}: ${msg}`);
    }

    const json = await res.json();
    return this.normalizeDecisionResponse(json, 'gemini_decision', model, options.questions);
  }

  /**
   * OpenRouter Decisions API (POST https://openrouter.ai/api/v1/decisions)
   * Supports google/gemini-decision-2, typesafe/jev-1.16, celeris/celeris-1.1-decision, etc.
   */
  async callOpenRouterDecision(options) {
    const apiKey = options.apiKey || this.settings.openRouterKey;
    if (!apiKey) {
      throw new Error('OpenRouter API Key is missing. Configure it in Settings.');
    }

    const model = options.model || 'google/gemini-decision-2';
    const questions = this.formatQuestionsForProvider(options.questions, 'openrouter_decision');

    const res = await fetch('https://openrouter.ai/api/v1/decisions', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        state: options.state,
        questions
      })
    });

    if (!res.ok) {
      const errText = await res.text();
      let msg = errText.slice(0, 220);
      try {
        const parsed = JSON.parse(errText);
        if (parsed.error?.message) msg = parsed.error.message;
      } catch {}
      throw new Error(`OpenRouter Decisions HTTP ${res.status}: ${msg}`);
    }

    const json = await res.json();
    return this.normalizeDecisionResponse(json, 'openrouter_decision', model, options.questions);
  }

  /**
   * Simple Jev Classifier API (Featherless Public Demo, Featherless Production, or Self-Hosted HF Server)
   * POST /v1/classifier (or /v1/systemone)
   */
  async callSimpleJev(options) {
    const endpoint = options.endpoint || this.resolveSimpleJevEndpoint(this.settings.simpleJevUrl);
    const model = options.model || 'featherless-ai/Qwen3.6-35B-A3B-classifier';
    const providerKey = options.isDemo ? 'simple_jev_demo' : 'simple_jev';
    const questions = this.formatQuestionsForProvider(options.questions, providerKey);

    const headers = { 'Content-Type': 'application/json' };
    if (!options.isDemo && options.apiKey) {
      headers['Authorization'] = `Bearer ${options.apiKey}`;
    }

    const body = { model, questions };
    if (Array.isArray(options.messages) && options.messages.length > 0) {
      body.messages = options.messages;
    } else {
      body.state = options.state;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      signal: options.signal,
      headers,
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const errText = await res.text();
      let msg = errText.slice(0, 220);
      try {
        const parsed = JSON.parse(errText);
        if (parsed.error?.message) msg = parsed.error.message;
        else if (parsed.detail) msg = typeof parsed.detail === 'string' ? parsed.detail : JSON.stringify(parsed.detail);
      } catch {}
      throw new Error(`Simple Jev HTTP ${res.status}: ${msg}`);
    }

    const json = await res.json();
    return this.normalizeDecisionResponse(json, providerKey, model, options.questions);
  }

  /**
   * Discover available models from a Simple Jev endpoint (GET /v1/models)
   */
  async listSimpleJevModels(endpointUrl = 'https://simple-jev-demo-api.featherless.ai/v1/classifier', apiKey = '') {
    const resolved = this.resolveSimpleJevEndpoint(endpointUrl);
    const modelsUrl = resolved.replace(/\/(classifier|systemone)$/, '/models');
    const headers = {};
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    const res = await fetch(modelsUrl, { method: 'GET', headers });
    if (!res.ok) {
      throw new Error(`Simple Jev /models HTTP ${res.status}`);
    }
    const json = await res.json();
    return Array.isArray(json.data) ? json.data.map(m => m.id).filter(Boolean) : [];
  }

  /**
   * Offline Mock Decision Model Simulator (zero API key, zero latency overhead)
   * Scores noul, choice, and score questions using lexical/semantic overlap and calibrated softmax distributions.
   */
  async simulateMockDecision(options = {}) {
    if (options.signal?.aborted) {
      const err = new Error('Execution aborted');
      err.name = 'AbortError';
      throw err;
    }

    // Small realistic System One delay (~45ms)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 35);
      if (options.signal) {
        options.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          const err = new Error('Execution aborted');
          err.name = 'AbortError';
          reject(err);
        }, { once: true });
      }
    });

    const stateText = typeof options.state === 'string'
      ? options.state
      : JSON.stringify(options.state || '');
    const stateLower = stateText.toLowerCase();

    const STOP_WORDS = new Set([
      'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
      'have', 'has', 'had', 'not', 'but', 'you', 'your', 'about', 'what', 'which',
      'does', 'did', 'will', 'would', 'could', 'should', 'into', 'onto', 'over',
      'under', 'user', 'input', 'message', 'text', 'state', 'question', 'please', 'any'
    ]);

    const tokenize = (str) => String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s_-]/g, ' ')
      .split(/[\s_-]+/)
      .filter(t => t.length >= 2 && !STOP_WORDS.has(t));

    const stateTokens = new Set(tokenize(stateText));

    const overlapScore = (text) => {
      const tokens = tokenize(text);
      if (tokens.length === 0) return 0;
      let hits = 0;
      for (const tok of tokens) {
        if (stateTokens.has(tok)) {
          hits += 1.0;
        } else if (tok.length >= 4 && stateLower.includes(tok.slice(0, Math.max(4, tok.length - 1)))) {
          hits += 0.65;
        }
      }
      return hits / Math.sqrt(tokens.length);
    };

    const softmax = (logits) => {
      const maxVal = Math.max(...logits);
      const exps = logits.map(v => Math.exp(v - maxVal));
      const sum = exps.reduce((a, b) => a + b, 0) || 1;
      return exps.map(v => v / sum);
    };

    const questions = options.questions || {};
    const answers = {};

    for (const [qId, q] of Object.entries(questions)) {
      const qType = q.type === 'predicate' ? 'noul' : String(q.type || 'noul').toLowerCase();

      if (qType === 'choice') {
        const criteria = q.criteria && typeof q.criteria === 'object' && !Array.isArray(q.criteria)
          ? q.criteria
          : { option_a: 'First option', option_b: 'Second option' };
        const keys = Object.keys(criteria);
        const logits = keys.map((k) => {
          const desc = criteria[k] || '';
          const exactKeyBoost = stateLower.includes(k.toLowerCase().replace(/_/g, ' ')) ? 2.4 : 0;
          const overlap = overlapScore(`${k} ${desc}`) * 2.6;
          // Mild prior penalty on generic catch-all keys so specific matches win cleanly
          const catchAllPenalty = /^(other|general|fallback|unknown|default)$/i.test(k) ? -0.15 : 0;
          return 0.2 + exactKeyBoost + overlap + catchAllPenalty;
        });

        const probsArr = softmax(logits);
        const probabilities = {};
        let bestKey = keys[0];
        let bestProb = -1;
        keys.forEach((k, idx) => {
          const p = Number(probsArr[idx].toFixed(4));
          probabilities[k] = p;
          if (p > bestProb) {
            bestProb = p;
            bestKey = k;
          }
        });
        answers[qId] = {
          type: 'choice',
          choice: bestKey,
          confidence: Number(bestProb.toFixed(4)),
          probabilities
        };
      } else if (qType === 'score') {
        const levels = Array.isArray(q.criteria) && q.criteria.length >= 2
          ? q.criteria
          : ['Low', 'Medium', 'High'];
        const highCues = /\b(urgent|critical|emergency|cancel|broken|severe|furious|immediately|attack|danger|crash|outage|blocked|refund)\b/i;
        const midCues = /\b(important|issue|problem|bug|stuck|frustrated|warn|delay|help|question|retry)\b/i;
        const lowCues = /\b(minor|routine|cosmetic|fine|good|thanks|great|peaceful|safe|normal|calm)\b/i;

        const targetNorm = highCues.test(stateText) ? 0.85 : midCues.test(stateText) ? 0.5 : lowCues.test(stateText) ? 0.15 : 0.4;
        const logits = levels.map((lvl, idx) => {
          const normIdx = levels.length > 1 ? idx / (levels.length - 1) : 0;
          const lexical = overlapScore(lvl) * 2.8;
          const cueAlignment = (1 - Math.abs(normIdx - targetNorm)) * 1.4;
          return lexical + cueAlignment;
        });

        const probsArr = softmax(logits);
        const probabilities = {};
        const legend = {};
        let expected = 0;
        levels.forEach((lvl, idx) => {
          const p = Number(probsArr[idx].toFixed(4));
          probabilities[String(idx)] = p;
          legend[String(idx)] = lvl;
          expected += idx * p;
        });

        // Spread-aware confidence (inspired by Gemini Decision 2)
        const maxVar = Math.pow((levels.length - 1) / 2, 2) || 1;
        let variance = 0;
        levels.forEach((_, idx) => {
          variance += probabilities[String(idx)] * Math.pow(idx - expected, 2);
        });
        const spreadConfidence = Math.max(0.05, Math.min(0.99, 1 - Math.sqrt(variance / maxVar)));

        answers[qId] = {
          type: 'score',
          score: Number(expected.toFixed(4)),
          confidence: Number(spreadConfidence.toFixed(4)),
          probabilities,
          legend
        };
      } else {
        // noul (yes/no)
        const trueText = q.criteria?.true || q.criteria?.true_description || q.instructions || '';
        const falseText = q.criteria?.false || q.criteria?.false_description || '';

        const posScore = overlapScore(trueText) + overlapScore(q.instructions || '') * 0.6;
        const negScore = overlapScore(falseText);
        const explicitNeg = /\b(no|not|never|none|cancel|safe|fine|nothing|false)\b/i.test(stateText) ? 0.25 : 0;
        const explicitPos = /\b(yes|please|urgent|refund|damaged|broken|attack|strike|hostile|error|crash|help)\b/i.test(stateText) ? 0.35 : 0;

        const logit = (posScore - negScore) * 2.4 + (explicitPos - explicitNeg);
        const prob = 1 / (1 + Math.exp(-logit));
        const noul = Number(Math.max(0.005, Math.min(0.995, prob)).toFixed(4));
        const confidence = Number(Math.max(noul, 1 - noul).toFixed(4));

        answers[qId] = {
          type: 'noul',
          noul,
          confidence,
          probabilities: { true: noul, false: Number((1 - noul).toFixed(4)) }
        };
      }
    }

    const approxInputTokens = Math.max(12, Math.ceil((stateText.length + JSON.stringify(questions).length) / 4));
    return {
      provider: 'mock',
      model: options.model || 'mock-decision',
      answers,
      usage: {
        input_tokens: approxInputTokens,
        output_tokens: 0
      }
    };
  }
}

