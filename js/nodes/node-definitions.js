/**
 * CosyUI v2 - Complete Node Taxonomy & Registry
 * 28 nodes across Flow, LLM, Frontend UI Widgets, Game Logic, and Utilities.
 */
import { GameLogicEngine, ConversationMemory } from '../engine/game-logic.js';
import { globalEvents } from '../utils/event-bus.js';

// Memory instances keyed by nodeId
const memoryBuffers = new Map();

export function clearAllMemoryBuffers() {
  memoryBuffers.clear();
}

export const NodeDefinitions = {
  // ==========================================
  // 1. FLOW & CONTROL
  // ==========================================

  'core.start': {
    title: 'Start',
    category: 'flow',
    icon: '▶',
    width: 210,
    inputs: {},
    outputs: {
      trigger: { label: 'Start', type: 'trigger' }
    },
    properties: {
      label: { type: 'text', label: 'Entry Name', default: 'Workflow Start' }
    },
    async execute(scope) {
      await scope.trigger('trigger');
    }
  },

  'core.trigger': {
    title: 'Manual Trigger',
    category: 'flow',
    icon: '⚡',
    width: 210,
    inputs: {},
    outputs: {
      trigger: { label: 'Pulse', type: 'trigger' }
    },
    properties: {
      actionName: { type: 'text', label: 'Label', default: 'Trigger Step' }
    },
    async execute(scope) {
      await scope.trigger('trigger');
    }
  },

  'core.sequence': {
    title: 'Sequence',
    category: 'flow',
    icon: '☰',
    width: 210,
    inputs: {
      trigger: { label: 'In', type: 'trigger' }
    },
    outputs: {
      step1: { label: 'Then 1', type: 'trigger' },
      step2: { label: 'Then 2', type: 'trigger' },
      step3: { label: 'Then 3', type: 'trigger' }
    },
    properties: {},
    async execute(scope) {
      await scope.trigger('step1');
      await scope.trigger('step2');
      await scope.trigger('step3');
    }
  },

  'core.branch': {
    title: 'Condition Branch',
    category: 'flow',
    icon: '⑂',
    width: 255,
    inputs: {
      trigger: { label: 'In', type: 'trigger' },
      left: { label: 'Value A', type: 'any' },
      right: { label: 'Value B', type: 'any' }
    },
    outputs: {
      onTrue: { label: 'True', type: 'trigger' },
      onFalse: { label: 'False', type: 'trigger' }
    },
    properties: {
      operator: {
        type: 'select',
        label: 'Operator',
        default: '>=',
        options: [
          { value: '==', label: 'Equals (==)' },
          { value: '!=', label: 'Not Equals (!=)' },
          { value: '>', label: 'Greater Than (>)' },
          { value: '>=', label: 'Greater or Equal (>=)' },
          { value: '<', label: 'Less Than (<)' },
          { value: '<=', label: 'Less or Equal (<=)' },
          { value: 'contains', label: 'Contains' },
          { value: 'not_contains', label: 'Does Not Contain' },
          { value: 'regex_match', label: 'Regex Match' }
        ]
      },
      compareValue: { type: 'text', label: 'Fallback Value B', default: '12' }
    },
    async execute(scope) {
      const a = await scope.getInputValue('left');
      let b = await scope.getInputValue('right');
      if (b === null || b === undefined || b === '') {
        b = scope.properties.compareValue;
      }
      const passed = GameLogicEngine.evaluateCondition(a, scope.properties.operator, b);
      scope.log(`${a} ${scope.properties.operator} ${b} => ${passed}`);
      await scope.trigger(passed ? 'onTrue' : 'onFalse');
    }
  },

  'core.switch': {
    title: 'Intent Switch',
    category: 'flow',
    icon: '⇄',
    width: 250,
    inputs: {
      trigger: { label: 'In', type: 'trigger' },
      input: { label: 'Text', type: 'string' }
    },
    outputs: {
      case1: { label: 'Match 1', type: 'trigger' },
      case2: { label: 'Match 2', type: 'trigger' },
      default: { label: 'Fallback', type: 'trigger' }
    },
    properties: {
      pattern1: { type: 'text', label: 'Keyword 1', default: 'attack' },
      pattern2: { type: 'text', label: 'Keyword 2', default: 'search' }
    },
    async execute(scope) {
      const val = String((await scope.getInputValue('input')) || '').toLowerCase();
      const p1 = String(scope.properties.pattern1 || '').toLowerCase();
      const p2 = String(scope.properties.pattern2 || '').toLowerCase();
      if (p1 && val.includes(p1)) {
        await scope.trigger('case1');
      } else if (p2 && val.includes(p2)) {
        await scope.trigger('case2');
      } else {
        await scope.trigger('default');
      }
    }
  },

  'core.delay': {
    title: 'Delay Timer',
    category: 'flow',
    icon: '⏱',
    width: 215,
    inputs: {
      trigger: { label: 'In', type: 'trigger' },
      ms: { label: 'Duration (ms)', type: 'number', default: 400 }
    },
    outputs: {
      trigger: { label: 'Done', type: 'trigger' }
    },
    properties: {
      duration: { type: 'number', label: 'Delay (ms)', default: 400 }
    },
    async execute(scope) {
      const time = Math.min(30000, Math.max(0, Number(await scope.getInputValue('ms')) || Number(scope.properties.duration) || 400));
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, time);
        if (scope.signal) {
          scope.signal.addEventListener('abort', () => {
            clearTimeout(timer);
            const err = new Error('Delay aborted');
            err.name = 'AbortError';
            reject(err);
          }, { once: true });
        }
      });
      await scope.trigger('trigger');
    }
  },

  // ==========================================
  // 2. LLM & PROMPT PIPELINE
  // ==========================================

  'llm.universal': {
    title: 'Universal LLM',
    category: 'llm',
    icon: '✦',
    width: 300,
    inputs: {
      trigger: { label: 'Generate', type: 'trigger' },
      prompt: { label: 'Prompt', type: 'string' },
      system: { label: 'System', type: 'string' },
      history: { label: 'Memory', type: 'array' }
    },
    outputs: {
      onComplete: { label: 'Done', type: 'trigger' },
      text: { label: 'Response', type: 'string' },
      json: { label: 'Parsed JSON', type: 'object' }
    },
    properties: {
      provider: {
        type: 'select',
        label: 'API Provider',
        default: 'default',
        options: [
          { value: 'default', label: 'Use Global Default (Settings)' },
          { value: 'mock', label: 'Offline Mock Simulator' },
          { value: 'openai', label: 'OpenAI' },
          { value: 'anthropic', label: 'Anthropic Claude' },
          { value: 'gemini', label: 'Google Gemini' },
          { value: 'openrouter', label: 'OpenRouter' },
          { value: 'ollama', label: 'Ollama (Local)' },
          { value: 'custom', label: 'Custom OpenAI-Compatible' }
        ]
      },
      model: { type: 'text', label: 'Model ID', default: 'gpt-4o-mini', placeholder: 'e.g. gpt-4o-mini, gemini-2.0-flash' },
      temperature: { type: 'number', label: 'Temperature', default: 0.7, step: 0.1, min: 0, max: 2 },
      systemPrompt: {
        type: 'textarea',
        label: 'System Prompt',
        rows: 3,
        default: 'You are an immersive Dungeon Master running an interactive adventure.'
      }
    },
    async execute(scope) {
      const userPrompt = (await scope.getInputValue('prompt')) || 'Describe the current scene.';
      const sysPrompt = (await scope.getInputValue('system')) || scope.properties.systemPrompt;
      const history = await scope.getInputValue('history');

      // Live streaming hook into connected UI chatboxes / story cards
      const streamTargets = scope.getStreamingTargets ? scope.getStreamingTargets('text') : [];
      const streamHandles = [];
      if (scope.playerBridge && streamTargets.length > 0) {
        for (const tNode of streamTargets) {
          const handle = scope.playerBridge.beginStream(tNode.id, scope.nodeId);
          if (handle) streamHandles.push(handle);
        }
      }

      const resultText = await scope.llmClient.complete({
        provider: scope.properties.provider,
        model: scope.properties.model,
        prompt: String(userPrompt),
        systemPrompt: String(sysPrompt),
        temperature: Number(scope.properties.temperature ?? 0.7),
        history: Array.isArray(history) ? history : [],
        signal: scope.signal,
        onToken: (chunk, full) => {
          scope.setOutputValue('text', full);
          for (const h of streamHandles) {
            h.update(full);
          }
        }
      });

      for (const h of streamHandles) {
        h.finish(resultText);
      }

      scope.setOutputValue('text', resultText);
      const parsedJson = scope.llmClient.extractJSON(resultText);
      if (parsedJson) {
        scope.setOutputValue('json', parsedJson);
      }
      scope.log(`Generated ${resultText.length} chars`);
      await scope.trigger('onComplete');
    }
  },

  'llm.decision': {
    title: 'Decision Model',
    category: 'llm',
    icon: '⚖',
    width: 315,
    inputs: {
      trigger: { label: 'Evaluate', type: 'trigger' },
      state: { label: 'State / Input', type: 'any' },
      instructions: { label: 'Question', type: 'string' },
      questionsJson: { label: 'Batch JSON', type: 'object' }
    },
    outputs: {
      onComplete: { label: 'Done', type: 'trigger' },
      onPass: { label: 'Yes / High Conf', type: 'trigger' },
      onFail: { label: 'No / Low Conf', type: 'trigger' },
      decision: { label: 'Decision', type: 'string' },
      value: { label: 'Score / Prob', type: 'number' },
      confidence: { label: 'Confidence', type: 'number' },
      passed: { label: 'Passed', type: 'boolean' },
      result: { label: 'Full Result', type: 'object' }
    },
    properties: {
      provider: {
        type: 'select',
        label: 'Decision Provider',
        default: 'default',
        options: [
          { value: 'default', label: 'Use Global Decision Default (Settings)' },
          { value: 'mock', label: 'Offline Mock Decision Simulator' },
          { value: 'gemini_decision', label: 'Google Gemini Decisions (gemini-decision-2)' },
          { value: 'openrouter_decision', label: 'OpenRouter Decisions (gemini-decision-2 / Jev)' },
          { value: 'simple_jev_demo', label: 'Simple Jev Public Demo (Free, No Key)' },
          { value: 'simple_jev', label: 'Simple Jev (Featherless / Self-Hosted)' }
        ]
      },
      model: {
        type: 'text',
        label: 'Model ID (blank = auto)',
        default: '',
        placeholder: 'gemini-decision-2, featherless-ai/Qwen3.6-35B-A3B-classifier'
      },
      questionType: {
        type: 'select',
        label: 'Question Type',
        default: 'choice',
        options: [
          { value: 'noul', label: 'Yes / No (noul)' },
          { value: 'choice', label: 'Single-Select (choice)' },
          { value: 'score', label: 'Rubric Rating (score)' },
          { value: 'batch', label: 'Multi-Question JSON (batch)' }
        ]
      },
      questionId: {
        type: 'text',
        label: 'Question Key',
        default: 'decision',
        placeholder: 'e.g. route, is_safe, urgency'
      },
      instructions: {
        type: 'textarea',
        label: 'Question Instructions',
        rows: 2,
        default: 'Which category best fits this input?'
      },
      criteria: {
        type: 'textarea',
        label: 'Criteria (key: desc / levels / JSON)',
        rows: 3,
        default: 'billing: Payments, refunds, or invoices\ntechnical: Bugs, crashes, or errors\ngeneral: General questions or feedback'
      },
      threshold: {
        type: 'number',
        label: 'Pass / Confidence Threshold (0–1)',
        default: 0.5,
        step: 0.05,
        min: 0,
        max: 1
      }
    },
    async execute(scope) {
      const state = await scope.getInputValue('state');
      const dynamicInstructions = await scope.getInputValue('instructions');
      const batchInput = await scope.getInputValue('questionsJson');

      const qType = scope.properties.questionType || 'choice';
      const qId = String(scope.properties.questionId || 'decision').replace(/[^A-Za-z0-9_-]/g, '_') || 'decision';
      const instructions = (dynamicInstructions !== null && dynamicInstructions !== undefined && String(dynamicInstructions).trim() !== '')
        ? String(dynamicInstructions)
        : String(scope.properties.instructions || 'Evaluate the provided input.');
      const threshold = Number.isFinite(Number(scope.properties.threshold)) ? Number(scope.properties.threshold) : 0.5;

      let questions = null;
      if (batchInput && typeof batchInput === 'object' && !Array.isArray(batchInput) && Object.keys(batchInput).length > 0) {
        questions = batchInput;
      } else if (qType === 'batch') {
        questions = scope.llmClient.parseDecisionCriteria('batch', scope.properties.criteria);
        if (!questions || typeof questions !== 'object' || Object.keys(questions).length === 0) {
          throw new Error('Batch mode requires a valid JSON questions map in Criteria or Batch JSON input.');
        }
      } else {
        const parsedCriteria = scope.llmClient.parseDecisionCriteria(qType, scope.properties.criteria);
        const qDef = { type: qType, instructions };
        if (parsedCriteria !== undefined) qDef.criteria = parsedCriteria;
        questions = { [qId]: qDef };
      }

      const response = await scope.llmClient.decide({
        provider: scope.properties.provider,
        model: scope.properties.model,
        state: state !== null && state !== undefined && state !== '' ? state : 'No input provided.',
        questions,
        signal: scope.signal
      });

      const primaryKey = response.answers[qId] ? qId : Object.keys(response.answers)[0];
      const primary = primaryKey ? response.answers[primaryKey] : null;

      let decision = '';
      let value = 0;
      let confidence = 0;
      let passed = false;

      if (primary) {
        if (primary.type === 'noul') {
          value = Number(primary.noul ?? 0);
          confidence = Number(primary.confidence ?? Math.max(value, 1 - value));
          passed = value >= threshold;
          decision = passed ? 'true' : 'false';
        } else if (primary.type === 'choice') {
          decision = String(primary.choice ?? '');
          confidence = Number(primary.confidence ?? 0);
          value = Number(primary.probabilities?.[decision] ?? confidence);
          passed = confidence >= threshold;
        } else if (primary.type === 'score') {
          value = Number(primary.score ?? 0);
          confidence = Number(primary.confidence ?? 0);
          const probs = primary.probabilities || {};
          const topIdx = Object.keys(probs).sort((a, b) => Number(probs[b]) - Number(probs[a]))[0];
          decision = (topIdx !== undefined && primary.legend?.[topIdx])
            ? String(primary.legend[topIdx])
            : String(value);
          passed = confidence >= threshold;
        } else {
          decision = JSON.stringify(primary);
          confidence = Number(primary.confidence ?? 1);
          passed = confidence >= threshold;
        }
      }

      scope.setOutputValue('decision', decision);
      scope.setOutputValue('value', value);
      scope.setOutputValue('confidence', confidence);
      scope.setOutputValue('passed', passed);
      scope.setOutputValue('result', response);

      scope.log(`[${response.model}] ${primaryKey || 'decision'} => ${decision} (val=${Number(value).toFixed(3)}, conf=${(confidence * 100).toFixed(1)}%)`);
      await scope.trigger('onComplete');
      await scope.trigger(passed ? 'onPass' : 'onFail');
    }
  },

  'llm.decision_router': {
    title: 'Decision Router',
    category: 'llm',
    icon: '⑃',
    width: 300,
    inputs: {
      trigger: { label: 'Route', type: 'trigger' },
      state: { label: 'State / Text', type: 'any' }
    },
    outputs: {
      routeA: { label: 'Route A', type: 'trigger' },
      routeB: { label: 'Route B', type: 'trigger' },
      routeC: { label: 'Route C', type: 'trigger' },
      lowConf: { label: 'Low Conf', type: 'trigger' },
      choice: { label: 'Chosen', type: 'string' },
      confidence: { label: 'Confidence', type: 'number' },
      probabilities: { label: 'Probabilities', type: 'object' }
    },
    properties: {
      provider: {
        type: 'select',
        label: 'Decision Provider',
        default: 'default',
        options: [
          { value: 'default', label: 'Use Global Decision Default (Settings)' },
          { value: 'mock', label: 'Offline Mock Decision Simulator' },
          { value: 'gemini_decision', label: 'Google Gemini Decisions (gemini-decision-2)' },
          { value: 'openrouter_decision', label: 'OpenRouter Decisions (gemini-decision-2 / Jev)' },
          { value: 'simple_jev_demo', label: 'Simple Jev Public Demo (Free, No Key)' },
          { value: 'simple_jev', label: 'Simple Jev (Featherless / Self-Hosted)' }
        ]
      },
      model: {
        type: 'text',
        label: 'Model ID (blank = auto)',
        default: '',
        placeholder: 'Auto (gemini-decision-2 / simple-jev)'
      },
      instructions: {
        type: 'textarea',
        label: 'Routing Question',
        rows: 2,
        default: 'Which route best matches the user request?'
      },
      optionA: { type: 'text', label: 'Route A (key: description)', default: 'billing: Payments, charges, invoices, or refunds' },
      optionB: { type: 'text', label: 'Route B (key: description)', default: 'technical: Bugs, errors, crashes, or outages' },
      optionC: { type: 'text', label: 'Route C (key: description)', default: 'general: General questions, onboarding, or other' },
      minConfidence: { type: 'number', label: 'Min Confidence (0–1)', default: 0.55, step: 0.05, min: 0, max: 1 }
    },
    async execute(scope) {
      const parseOption = (raw, fallbackKey) => {
        const str = String(raw || '').trim();
        if (!str) return null;
        const idx = str.indexOf(':');
        if (idx > 0) {
          return { key: str.slice(0, idx).trim() || fallbackKey, desc: str.slice(idx + 1).trim() };
        }
        return { key: str, desc: '' };
      };

      const optA = parseOption(scope.properties.optionA, 'route_a');
      const optB = parseOption(scope.properties.optionB, 'route_b');
      const optC = parseOption(scope.properties.optionC, 'route_c');

      const criteria = {};
      const keyToPort = {};
      if (optA) { criteria[optA.key] = optA.desc; keyToPort[optA.key] = 'routeA'; }
      if (optB) { criteria[optB.key] = optB.desc; keyToPort[optB.key] = 'routeB'; }
      if (optC) { criteria[optC.key] = optC.desc; keyToPort[optC.key] = 'routeC'; }

      if (Object.keys(criteria).length < 2) {
        throw new Error('Decision Router requires at least two routes (Route A and Route B).');
      }

      const state = await scope.getInputValue('state');
      const minConf = Number.isFinite(Number(scope.properties.minConfidence)) ? Number(scope.properties.minConfidence) : 0.55;

      const response = await scope.llmClient.decide({
        provider: scope.properties.provider,
        model: scope.properties.model,
        state: state !== null && state !== undefined && state !== '' ? state : 'No input provided.',
        questions: {
          route: {
            type: 'choice',
            instructions: String(scope.properties.instructions || 'Which route best matches the user request?'),
            criteria
          }
        },
        signal: scope.signal
      });

      const ans = response.answers.route || Object.values(response.answers)[0] || {};
      const chosen = String(ans.choice || '');
      const confidence = Number(ans.confidence ?? 0);
      const probabilities = ans.probabilities || {};

      scope.setOutputValue('choice', chosen);
      scope.setOutputValue('confidence', confidence);
      scope.setOutputValue('probabilities', probabilities);

      const targetPort = confidence >= minConf && keyToPort[chosen] ? keyToPort[chosen] : 'lowConf';
      scope.log(`[${response.model}] choice="${chosen}" (${(confidence * 100).toFixed(1)}%) => ${targetPort}`);
      await scope.trigger(targetPort);
    }
  },

  'llm.mock': {
    title: 'Quick Mock LLM',
    category: 'llm',
    icon: '◈',
    width: 260,
    inputs: {
      trigger: { label: 'Generate', type: 'trigger' },
      context: { label: 'Input', type: 'any' }
    },
    outputs: {
      trigger: { label: 'Done', type: 'trigger' },
      narrative: { label: 'Text', type: 'string' }
    },
    properties: {
      persona: {
        type: 'select',
        label: 'Persona',
        default: 'dungeon_master',
        options: [
          { value: 'dungeon_master', label: 'Fantasy Dungeon Master' },
          { value: 'sci_fi_ship', label: 'Sci-Fi Ship Computer' },
          { value: 'debate_pro', label: 'Debater (Pro)' },
          { value: 'debate_con', label: 'Debater (Con)' },
          { value: 'debate_moderator', label: 'Debate Moderator' },
          { value: 'support_agent', label: 'Support Specialist' }
        ]
      }
    },
    async execute(scope) {
      const ctxVal = await scope.getInputValue('context');
      const streamTargets = scope.getStreamingTargets ? scope.getStreamingTargets('narrative') : [];
      const streamHandles = [];
      if (scope.playerBridge && streamTargets.length > 0) {
        for (const tNode of streamTargets) {
          const handle = scope.playerBridge.beginStream(tNode.id, scope.nodeId);
          if (handle) streamHandles.push(handle);
        }
      }

      const text = await scope.llmClient.simulateMockLLM({
        prompt: String(ctxVal || 'Continue'),
        systemPrompt: scope.properties.persona,
        signal: scope.signal,
        onToken: (t, full) => {
          scope.setOutputValue('narrative', full);
          for (const h of streamHandles) h.update(full);
        }
      });

      for (const h of streamHandles) h.finish(text);
      scope.setOutputValue('narrative', text);
      await scope.trigger('trigger');
    }
  },

  'llm.prompt': {
    title: 'Prompt Template',
    category: 'llm',
    icon: '✎',
    width: 280,
    inputs: {
      a: { label: 'Input A', type: 'any' },
      b: { label: 'Input B', type: 'any' },
      c: { label: 'Input C', type: 'any' }
    },
    outputs: {
      prompt: { label: 'Prompt', type: 'string' }
    },
    properties: {
      template: {
        type: 'textarea',
        label: 'Template ({{a}}, {{b}}, {{c}}, {{var.x}})',
        rows: 3,
        default: 'Action: {{a}}\nRoll Result: {{b}}\nPlayer HP: {{var.hp}}'
      }
    },
    async evaluate(scope) {
      const a = await scope.getInputValue('a');
      const b = await scope.getInputValue('b');
      const c = await scope.getInputValue('c');
      const vars = scope.getAllVariables ? scope.getAllVariables() : {};
      const rendered = scope.llmClient.renderTemplate(scope.properties.template, {
        a: a ?? '',
        b: b ?? '',
        c: c ?? '',
        var: vars
      });
      return { prompt: rendered };
    }
  },

  'llm.json_parse': {
    title: 'JSON Extractor',
    category: 'llm',
    icon: '{}',
    width: 250,
    inputs: {
      text: { label: 'Raw Text', type: 'string' }
    },
    outputs: {
      object: { label: 'Object', type: 'object' },
      fieldValue: { label: 'Field Value', type: 'any' }
    },
    properties: {
      fieldPath: { type: 'text', label: 'Extract Field Path', default: 'narrative', placeholder: 'e.g. choices or stats.hp' }
    },
    async evaluate(scope) {
      const raw = await scope.getInputValue('text');
      const parsed = typeof raw === 'object' && raw !== null ? raw : scope.llmClient.extractJSON(String(raw || ''));
      let extracted = null;
      if (parsed && scope.properties.fieldPath) {
        const parts = String(scope.properties.fieldPath).split('.');
        let curr = parsed;
        for (const p of parts) {
          if (curr === null || curr === undefined) { curr = null; break; }
          curr = curr[p];
        }
        extracted = curr;
      }
      return { object: parsed || {}, fieldValue: extracted };
    }
  },

  'llm.memory': {
    title: 'Chat Memory',
    category: 'llm',
    icon: '◷',
    width: 255,
    inputs: {
      trigger: { label: 'Append', type: 'trigger' },
      clear: { label: 'Clear', type: 'trigger' },
      userMsg: { label: 'User Msg', type: 'string' },
      assistantMsg: { label: 'AI Msg', type: 'string' }
    },
    outputs: {
      trigger: { label: 'Done', type: 'trigger' },
      history: { label: 'History', type: 'array' },
      transcript: { label: 'Transcript', type: 'string' }
    },
    properties: {
      maxMessages: { type: 'number', label: 'Window Size', default: 12, min: 2, max: 100 }
    },
    async execute(scope, inPortName) {
      let mem = memoryBuffers.get(scope.nodeId);
      if (!mem) {
        mem = new ConversationMemory(Number(scope.properties.maxMessages) || 12);
        memoryBuffers.set(scope.nodeId, mem);
      }
      mem.maxMessages = Number(scope.properties.maxMessages) || 12;

      if (inPortName === 'clear') {
        mem.clear();
      } else {
        const u = await scope.getInputValue('userMsg');
        const a = await scope.getInputValue('assistantMsg');
        if (u) mem.add('user', u);
        if (a) mem.add('assistant', a);
      }

      scope.setOutputValue('history', mem.getHistory());
      scope.setOutputValue('transcript', mem.formatTranscript());
      await scope.trigger('trigger');
    },
    async evaluate(scope) {
      const mem = memoryBuffers.get(scope.nodeId);
      return {
        history: mem ? mem.getHistory() : [],
        transcript: mem ? mem.formatTranscript() : ''
      };
    }
  },

  // ==========================================
  // 3. GAME & WORKFLOW LOGIC
  // ==========================================

  'game.dice': {
    title: 'Dice Roller',
    category: 'game',
    icon: '⚄',
    width: 240,
    inputs: {
      trigger: { label: 'Roll', type: 'trigger' },
      notation: { label: 'Formula', type: 'string' }
    },
    outputs: {
      trigger: { label: 'Rolled', type: 'trigger' },
      total: { label: 'Total', type: 'number' },
      summary: { label: 'Summary', type: 'string' },
      isCrit: { label: 'Is Crit', type: 'boolean' }
    },
    properties: {
      formula: { type: 'text', label: 'Dice Formula', default: '1d20+2', placeholder: '1d20+5, 2d20kh1, 3d6' }
    },
    async execute(scope) {
      const expr = (await scope.getInputValue('notation')) || scope.properties.formula || '1d20';
      const result = GameLogicEngine.rollDice(expr);
      scope.setOutputValue('total', result.total);
      scope.setOutputValue('summary', result.summary);
      scope.setOutputValue('isCrit', result.isCrit);
      scope.log(result.summary);
      await scope.trigger('trigger');
    }
  },

  'game.var_get': {
    title: 'Get Variable',
    category: 'game',
    icon: '↗',
    width: 220,
    inputs: {},
    outputs: {
      value: { label: 'Value', type: 'any' }
    },
    properties: {
      name: { type: 'text', label: 'Variable Name', default: 'hp' },
      fallback: { type: 'text', label: 'Default Value', default: '100' }
    },
    async evaluate(scope) {
      const v = scope.getVariable(scope.properties.name);
      return { value: v !== undefined ? v : scope.properties.fallback };
    }
  },

  'game.var_set': {
    title: 'Modify Variable',
    category: 'game',
    icon: '✎',
    width: 255,
    inputs: {
      trigger: { label: 'Apply', type: 'trigger' },
      value: { label: 'Value', type: 'any' }
    },
    outputs: {
      trigger: { label: 'Done', type: 'trigger' },
      result: { label: 'New Value', type: 'any' }
    },
    properties: {
      name: { type: 'text', label: 'Variable Name', default: 'hp' },
      operation: {
        type: 'select',
        label: 'Operation',
        default: 'add',
        options: [
          { value: 'set', label: 'Set (=)' },
          { value: 'add', label: 'Add (+)' },
          { value: 'subtract', label: 'Subtract (-)' },
          { value: 'push', label: 'Add Item to List' },
          { value: 'remove', label: 'Remove Item from List' }
        ]
      },
      amount: { type: 'text', label: 'Fallback Value', default: '-10' }
    },
    async execute(scope) {
      const varName = scope.properties.name || 'hp';
      const op = scope.properties.operation || 'set';
      let incoming = await scope.getInputValue('value');
      if (incoming === null || incoming === undefined || incoming === '') {
        incoming = scope.properties.amount;
      }

      const curr = scope.getVariable(varName);
      let nextVal = curr;

      if (op === 'set') {
        const num = Number(incoming);
        nextVal = (incoming !== '' && !Number.isNaN(num)) ? num : incoming;
      } else if (op === 'add') {
        nextVal = (Number(curr) || 0) + (Number(incoming) || 0);
      } else if (op === 'subtract') {
        nextVal = (Number(curr) || 0) - (Number(incoming) || 0);
      } else if (op === 'push') {
        const arr = Array.isArray(curr) ? [...curr] : [];
        if (incoming) arr.push(incoming);
        nextVal = arr;
      } else if (op === 'remove') {
        const arr = Array.isArray(curr) ? [...curr] : [];
        const idx = arr.findIndex(item => String(item).toLowerCase() === String(incoming).toLowerCase());
        if (idx !== -1) arr.splice(idx, 1);
        nextVal = arr;
      }

      scope.setVariable(varName, nextVal);
      scope.setOutputValue('result', nextVal);
      scope.log(`${varName} = ${JSON.stringify(nextVal)}`);
      await scope.trigger('trigger');
    }
  },

  'game.state': {
    title: 'State Machine',
    category: 'game',
    icon: '◎',
    width: 245,
    inputs: {
      trigger: { label: 'Check / Set', type: 'trigger' },
      newState: { label: 'Set State', type: 'string' }
    },
    outputs: {
      stateA: { label: 'State A', type: 'trigger' },
      stateB: { label: 'State B', type: 'trigger' },
      other: { label: 'Other', type: 'trigger' },
      current: { label: 'Current', type: 'string' }
    },
    properties: {
      variableName: { type: 'text', label: 'State Variable', default: 'scene' },
      matchA: { type: 'text', label: 'State A Name', default: 'explore' },
      matchB: { type: 'text', label: 'State B Name', default: 'combat' }
    },
    async execute(scope) {
      const varName = scope.properties.variableName || 'scene';
      const setVal = await scope.getInputValue('newState');
      if (setVal) {
        scope.setVariable(varName, String(setVal));
      }
      const curr = String(scope.getVariable(varName) || scope.properties.matchA || 'explore');
      scope.setOutputValue('current', curr);
      if (curr.toLowerCase() === String(scope.properties.matchA).toLowerCase()) {
        await scope.trigger('stateA');
      } else if (curr.toLowerCase() === String(scope.properties.matchB).toLowerCase()) {
        await scope.trigger('stateB');
      } else {
        await scope.trigger('other');
      }
    }
  },

  'game.math': {
    title: 'Math Operation',
    category: 'game',
    icon: '∑',
    width: 225,
    inputs: {
      a: { label: 'A', type: 'number', default: 0 },
      b: { label: 'B', type: 'number', default: 1 }
    },
    outputs: {
      result: { label: 'Result', type: 'number' }
    },
    properties: {
      op: {
        type: 'select',
        label: 'Operation',
        default: 'add',
        options: [
          { value: 'add', label: 'A + B' },
          { value: 'sub', label: 'A - B' },
          { value: 'mul', label: 'A × B' },
          { value: 'div', label: 'A ÷ B' },
          { value: 'min', label: 'Min(A, B)' },
          { value: 'max', label: 'Max(A, B)' }
        ]
      }
    },
    async evaluate(scope) {
      const a = Number(await scope.getInputValue('a')) || 0;
      const b = Number(await scope.getInputValue('b')) || 0;
      let res = 0;
      switch (scope.properties.op) {
        case 'add': res = a + b; break;
        case 'sub': res = a - b; break;
        case 'mul': res = a * b; break;
        case 'div': res = b !== 0 ? a / b : 0; break;
        case 'min': res = Math.min(a, b); break;
        case 'max': res = Math.max(a, b); break;
      }
      return { result: Math.round(res * 1000) / 1000 };
    }
  },

  'game.text_ops': {
    title: 'Text Processor',
    category: 'game',
    icon: '¶',
    width: 245,
    inputs: {
      a: { label: 'Text A', type: 'string' },
      b: { label: 'Text B', type: 'string' }
    },
    outputs: {
      result: { label: 'Output', type: 'string' }
    },
    properties: {
      mode: {
        type: 'select',
        label: 'Transform',
        default: 'concat',
        options: [
          { value: 'concat', label: 'Join (A + B)' },
          { value: 'uppercase', label: 'UPPERCASE' },
          { value: 'lowercase', label: 'lowercase' },
          { value: 'trim', label: 'Trim Whitespace' },
          { value: 'replace', label: 'Replace Pattern' }
        ]
      },
      separator: { type: 'text', label: 'Separator / Find', default: '\n' }
    },
    async evaluate(scope) {
      const a = String((await scope.getInputValue('a')) ?? '');
      const b = String((await scope.getInputValue('b')) ?? '');
      const sep = scope.properties.separator ?? '';
      let out = a;
      switch (scope.properties.mode) {
        case 'concat': out = b ? `${a}${sep}${b}` : a; break;
        case 'uppercase': out = a.toUpperCase(); break;
        case 'lowercase': out = a.toLowerCase(); break;
        case 'trim': out = a.trim(); break;
        case 'replace': out = sep ? a.split(sep).join(b) : a; break;
      }
      return { result: out };
    }
  },

  // ==========================================
  // 4. FRONTEND UI CUSTOMIZER NODES
  // ==========================================

  'ui.theme': {
    title: 'UI Theme & Layout',
    category: 'ui',
    icon: '◐',
    width: 255,
    inputs: {
      trigger: { label: 'Apply', type: 'trigger' }
    },
    outputs: {},
    properties: {
      theme: {
        type: 'select',
        label: 'Player Palette',
        default: 'cosy-dark',
        options: [
          { value: 'cosy-dark', label: 'Cosy Obsidian (Dark)' },
          { value: 'parchment', label: 'Tavern Parchment (RPG)' },
          { value: 'cyberpunk', label: 'Neon Terminal (Sci-Fi)' },
          { value: 'emerald', label: 'Emerald Grove' },
          { value: 'minimal-light', label: 'Crisp Daylight (Light)' }
        ]
      },
      accentColor: { type: 'color', label: 'Accent Color', default: '#f59e0b' },
      fontStyle: {
        type: 'select',
        label: 'Typography',
        default: 'sans',
        options: [
          { value: 'sans', label: 'Modern Sans' },
          { value: 'serif', label: 'Storybook Serif' },
          { value: 'mono', label: 'Terminal Monospace' }
        ]
      },
      layout: {
        type: 'select',
        label: 'Widget Layout',
        default: 'stack',
        options: [
          { value: 'stack', label: 'Single Column Stack' },
          { value: 'grid', label: 'Responsive 2-Column Grid' }
        ]
      }
    },
    async execute(scope) {
      if (scope.playerBridge) {
        scope.playerBridge.applyThemeConfig(scope.properties);
      }
    }
  },

  'ui.header': {
    title: 'UI Header Banner',
    category: 'ui',
    icon: '▬',
    width: 250,
    inputs: {
      trigger: { label: 'Update', type: 'trigger' },
      title: { label: 'Title', type: 'string' },
      subtitle: { label: 'Subtitle', type: 'string' }
    },
    outputs: {},
    properties: {
      title: { type: 'text', label: 'Title', default: 'The Sunken Sanctum' },
      subtitle: { type: 'text', label: 'Subtitle', default: 'Interactive LLM Tabletop Adventure' },
      badge: { type: 'text', label: 'Status Badge', default: 'Chapter I' }
    },
    async execute(scope) {
      const title = (await scope.getInputValue('title')) || scope.properties.title;
      const subtitle = (await scope.getInputValue('subtitle')) || scope.properties.subtitle;
      if (scope.playerBridge) {
        scope.playerBridge.updateHeaderWidget(scope.nodeId, title, subtitle, scope.properties.badge);
      }
    }
  },

  'ui.story': {
    title: 'UI Story / Markdown',
    category: 'ui',
    icon: '▤',
    width: 265,
    inputs: {
      trigger: { label: 'Display', type: 'trigger' },
      text: { label: 'Content', type: 'string' }
    },
    outputs: {
      trigger: { label: 'Shown', type: 'trigger' }
    },
    properties: {
      title: { type: 'text', label: 'Card Title', default: 'Chronicle' },
      text: {
        type: 'textarea',
        label: 'Initial Text (Markdown)',
        rows: 3,
        default: 'Torchlight flickers across the ancient stone altar. A faint hum emanates from the sealed doorway ahead.'
      },
      appendMode: { type: 'checkbox', label: 'Append new entries', default: false }
    },
    async execute(scope) {
      const text = await scope.getInputValue('text');
      if (scope.playerBridge && text !== null && text !== undefined && text !== '') {
        scope.playerBridge.updateStoryWidget(scope.nodeId, String(text), Boolean(scope.properties.appendMode));
      }
      await scope.trigger('trigger');
    }
  },

  'ui.chatbox': {
    title: 'UI Chatbox',
    category: 'ui',
    icon: '◫',
    width: 270,
    inputs: {
      trigger: { label: 'Send AI Reply', type: 'trigger' },
      reply: { label: 'AI Message', type: 'string' }
    },
    outputs: {
      onMessage: { label: 'On User Send', type: 'trigger' },
      message: { label: 'User Text', type: 'string' }
    },
    properties: {
      title: { type: 'text', label: 'Chat Header', default: 'AI Assistant' },
      welcomeMessage: { type: 'textarea', label: 'Welcome Message', rows: 2, default: 'Hello! Send a message below to run the connected node pipeline.' },
      placeholder: { type: 'text', label: 'Input Placeholder', default: 'Type your message...' }
    },
    async execute(scope) {
      const reply = await scope.getInputValue('reply');
      if (scope.playerBridge && reply !== null && reply !== undefined && reply !== '') {
        scope.playerBridge.addAssistantMessage(scope.nodeId, String(reply));
      }
    }
  },

  'ui.stat_bar': {
    title: 'UI Stat Bar',
    category: 'ui',
    icon: '▰',
    width: 250,
    inputs: {
      trigger: { label: 'Refresh', type: 'trigger' },
      value: { label: 'Current', type: 'number' }
    },
    outputs: {},
    properties: {
      label: { type: 'text', label: 'Stat Label', default: 'Health' },
      variableName: { type: 'text', label: 'Bound Variable', default: 'hp' },
      value: { type: 'number', label: 'Initial Value', default: 100 },
      max: { type: 'number', label: 'Max Value', default: 100 },
      style: {
        type: 'select',
        label: 'Bar Color',
        default: 'hp',
        options: [
          { value: 'hp', label: 'Crimson (HP)' },
          { value: 'mana', label: 'Azure (Mana / Energy)' },
          { value: 'xp', label: 'Amber (XP / Gold)' },
          { value: 'shield', label: 'Emerald (Shield / Hull)' },
          { value: 'stamina', label: 'Violet (Sanity / Power)' }
        ]
      }
    },
    async execute(scope) {
      const incoming = await scope.getInputValue('value');
      const val = incoming !== null && incoming !== undefined
        ? Number(incoming)
        : Number(scope.getVariable(scope.properties.variableName) ?? scope.properties.value ?? 100);
      if (scope.playerBridge) {
        scope.playerBridge.updateStatBar(scope.nodeId, val, Number(scope.properties.max || 100));
      }
    }
  },

  'ui.variable_display': {
    title: 'UI Stats HUD',
    category: 'ui',
    icon: '⊞',
    width: 250,
    inputs: {},
    outputs: {},
    properties: {
      title: { type: 'text', label: 'HUD Title', default: 'Status' },
      variables: { type: 'text', label: 'Variables (comma-separated)', default: 'gold, turn, scene' }
    }
  },

  'ui.choice_buttons': {
    title: 'UI Choice Buttons',
    category: 'ui',
    icon: '☰',
    width: 265,
    inputs: {
      trigger: { label: 'Set Choices', type: 'trigger' },
      choices: { label: 'Choices List', type: 'array' }
    },
    outputs: {
      onSelect: { label: 'On Choice', type: 'trigger' },
      selected: { label: 'Chosen Text', type: 'string' },
      index: { label: 'Index', type: 'number' }
    },
    properties: {
      title: { type: 'text', label: 'Prompt Label', default: 'Choose your action' },
      choices: {
        type: 'textarea',
        label: 'Default Choices (one per line)',
        isList: true,
        rows: 3,
        default: ['Search the ancient altar', 'Draw weapon and advance', 'Cast protective ward']
      }
    },
    async execute(scope) {
      const list = await scope.getInputValue('choices');
      if (scope.playerBridge && Array.isArray(list) && list.length > 0) {
        scope.playerBridge.updateChoiceButtons(scope.nodeId, list);
      }
    }
  },

  'ui.inventory': {
    title: 'UI Inventory Grid',
    category: 'ui',
    icon: '❖',
    width: 250,
    inputs: {},
    outputs: {
      onUse: { label: 'On Use Item', type: 'trigger' },
      item: { label: 'Item Name', type: 'string' }
    },
    properties: {
      title: { type: 'text', label: 'Panel Title', default: 'Inventory' },
      variableName: { type: 'text', label: 'Bound Array Var', default: 'inventory' },
      items: { type: 'text', label: 'Default Items', isList: true, default: ['Iron Sword', 'Health Potion', 'Torch'] }
    }
  },

  'ui.input_form': {
    title: 'UI Input Bar',
    category: 'ui',
    icon: '⌨',
    width: 255,
    inputs: {},
    outputs: {
      onSubmit: { label: 'On Submit', type: 'trigger' },
      value: { label: 'Input Text', type: 'string' }
    },
    properties: {
      label: { type: 'text', label: 'Field Label', default: 'Command Input' },
      placeholder: { type: 'text', label: 'Placeholder', default: 'Enter a command or topic...' },
      buttonText: { type: 'text', label: 'Submit Label', default: 'Submit' }
    }
  },

  'ui.action_button': {
    title: 'UI Action Button',
    category: 'ui',
    icon: '▣',
    width: 235,
    inputs: {},
    outputs: {
      onClick: { label: 'On Click', type: 'trigger' }
    },
    properties: {
      label: { type: 'text', label: 'Button Text', default: 'Next Round' },
      variant: {
        type: 'select',
        label: 'Style',
        default: 'primary',
        options: [
          { value: 'primary', label: 'Accent Primary' },
          { value: 'secondary', label: 'Subtle Outline' },
          { value: 'danger', label: 'Danger / Alert' }
        ]
      }
    }
  },

  // ==========================================
  // 5. UTILITIES
  // ==========================================

  'util.constant': {
    title: 'Constant Value',
    category: 'utils',
    icon: '≡',
    width: 235,
    inputs: {},
    outputs: {
      value: { label: 'Value', type: 'any' }
    },
    properties: {
      value: { type: 'textarea', label: 'Value', rows: 2, default: 'Hello from CosyUI' }
    },
    async evaluate(scope) {
      return { value: scope.properties.value };
    }
  },

  'util.logger': {
    title: 'Debug Log',
    category: 'utils',
    icon: '⌘',
    width: 225,
    inputs: {
      trigger: { label: 'Log', type: 'trigger' },
      data: { label: 'Value', type: 'any' }
    },
    outputs: {
      trigger: { label: 'Done', type: 'trigger' }
    },
    properties: {
      prefix: { type: 'text', label: 'Tag', default: 'DEBUG' }
    },
    async execute(scope) {
      const data = await scope.getInputValue('data');
      const formatted = typeof data === 'object' ? JSON.stringify(data) : String(data);
      scope.log(`${scope.properties.prefix}: ${formatted}`);
      globalEvents.emit('toast', { type: 'info', message: `${scope.properties.prefix}: ${formatted.slice(0, 90)}` });
      await scope.trigger('trigger');
    }
  }
};

export class NodeRegistry {
  constructor() {
    this.definitions = new Map();
    for (const [type, def] of Object.entries(NodeDefinitions)) {
      this.definitions.set(type, { type, ...def });
    }
  }

  get(type) {
    return this.definitions.get(type) || null;
  }

  getAll() {
    return Array.from(this.definitions.values());
  }

  getByCategory(category) {
    if (!category || category === 'all') return this.getAll();
    return this.getAll().filter(d => d.category === category);
  }
}
