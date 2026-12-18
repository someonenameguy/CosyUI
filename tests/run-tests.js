/**
 * CosyUI v2 - Headless Automated Test Suite
 * Runs in Node.js with zero external dependencies.
 */
import { CosyTestRunner } from './test-framework.js';
import { MathUtils } from '../js/utils/math.js';
import { Sanitizer } from '../js/utils/sanitizer.js';
import { GraphModel } from '../js/engine/graph-model.js';
import { GraphRuntime } from '../js/engine/runtime.js';
import { GameLogicEngine, ConversationMemory } from '../js/engine/game-logic.js';
import { UniversalLLMClient } from '../js/engine/llm-client.js';
import { NodeRegistry } from '../js/nodes/node-definitions.js';
import { ProjectStorage } from '../js/storage/project-storage.js';
import { ProjectTemplates } from '../js/storage/templates.js';

const runner = new CosyTestRunner();

// ----------------------------------------------------
// SUITE 1: Math & Geometry Engine
// ----------------------------------------------------
runner.describe('Math & Geometry Engine', () => {
  runner.it('transforms screen coordinates to world coordinates correctly', () => {
    const world = MathUtils.screenToWorld(200, 300, 50, 100, 1.5);
    runner.assertApprox(world.x, 100);
    runner.assertApprox(world.y, 133.333, 0.01);
  });

  runner.it('transforms world coordinates to screen coordinates correctly', () => {
    const screen = MathUtils.worldToScreen(100, 133.333, 50, 100, 1.5);
    runner.assertApprox(screen.x, 200);
    runner.assertApprox(screen.y, 300, 0.01);
  });

  runner.it('clamps values and snaps to grid accurately', () => {
    runner.assertEqual(MathUtils.clamp(15, 0, 10), 10);
    runner.assertEqual(MathUtils.clamp(-5, 0, 10), 0);
    runner.assertEqual(MathUtils.snapToGrid(25, 16), 32);
  });

  runner.it('calculates cubic Bézier curves and hit tests them accurately', () => {
    const bezier = MathUtils.calculateCubicBezier(0, 0, 200, 100);
    runner.assertTrue(bezier.path.startsWith('M 0.0 0.0 C'));
    runner.assertTrue(MathUtils.hitTestBezier(0, 0, 0, 0, 200, 100, 5));
    runner.assertTrue(MathUtils.hitTestBezier(200, 100, 0, 0, 200, 100, 5));
    runner.assertFalse(MathUtils.hitTestBezier(500, 500, 0, 0, 200, 100, 5));
  });

  runner.it('calculates AABB and marquee rectangle intersection', () => {
    const nodes = [
      { x: 100, y: 100, width: 200, height: 150 },
      { x: 400, y: 300, width: 200, height: 150 }
    ];
    const aabb = MathUtils.calculateAABB(nodes, 20);
    runner.assertEqual(aabb.minX, 80);
    runner.assertEqual(aabb.maxX, 620);
    runner.assertTrue(MathUtils.rectsIntersect({ x: 0, y: 0, w: 50, h: 50 }, { x: 25, y: 25, w: 50, h: 50 }));
    runner.assertFalse(MathUtils.rectsIntersect({ x: 0, y: 0, w: 20, h: 20 }, { x: 50, y: 50, w: 20, h: 20 }));
  });
});

// ----------------------------------------------------
// SUITE 2: Sanitizer, Type Checking, Markdown & Security
// ----------------------------------------------------
runner.describe('Sanitizer, Type Compatibility & Security', () => {
  runner.it('validates port connection compatibility', () => {
    runner.assertTrue(Sanitizer.areTypesCompatible('trigger', 'trigger'));
    runner.assertFalse(Sanitizer.areTypesCompatible('trigger', 'string'));
    runner.assertTrue(Sanitizer.areTypesCompatible('number', 'string'));
    runner.assertTrue(Sanitizer.areTypesCompatible('number', 'any'));
    runner.assertFalse(Sanitizer.areTypesCompatible('boolean', 'array'));
  });

  runner.it('coerces data types safely', () => {
    runner.assertEqual(Sanitizer.coerceValue(123, 'string'), '123');
    runner.assertEqual(Sanitizer.coerceValue('456', 'number'), 456);
    runner.assertEqual(Sanitizer.coerceValue('invalid', 'number'), 0);
    runner.assertEqual(Sanitizer.coerceValue(1, 'boolean'), true);
    runner.assertEqual(Sanitizer.coerceValue('false', 'boolean'), false);
    runner.assertDeepEqual(Sanitizer.coerceValue('a, b', 'array'), ['a', 'b']);
  });

  runner.it('scrubs sensitive API keys from project exports', () => {
    const dirty = {
      apiKey: 'sk-global-secret',
      metadata: { title: 'Secret Project' },
      nodes: [
        {
          id: 'n1',
          type: 'llm.universal',
          properties: { apiKey: 'sk-node-secret', openAiKey: 'sk-proj-secret', model: 'gpt-4o' }
        }
      ]
    };
    const clean = Sanitizer.scrubSensitiveKeys(dirty);
    runner.assertEqual(clean.apiKey, undefined);
    runner.assertEqual(clean.nodes[0].properties.apiKey, undefined);
    runner.assertEqual(clean.nodes[0].properties.openAiKey, undefined);
    runner.assertEqual(clean.nodes[0].properties.model, 'gpt-4o');
  });

  runner.it('detects circular graph dependencies', () => {
    const conns = new Map([
      ['c1', { fromNode: 'n1', toNode: 'n2' }],
      ['c2', { fromNode: 'n2', toNode: 'n3' }]
    ]);
    runner.assertTrue(Sanitizer.detectCycle(conns, 'n3', 'n1'));
    runner.assertFalse(Sanitizer.detectCycle(conns, 'n1', 'n3'));
  });

  runner.it('renders safe markdown while escaping XSS payloads', () => {
    const html = Sanitizer.renderSafeMarkdown('**Bold** and <script>alert(1)</script>');
    runner.assertTrue(html.includes('<strong>Bold</strong>'));
    runner.assertFalse(html.includes('<script>'));
    runner.assertTrue(html.includes('&lt;script&gt;'));
  });
});

// ----------------------------------------------------
// SUITE 3: Graph Data Model, Persistence & Auto-Layout
// ----------------------------------------------------
runner.describe('Graph Data Model & Persistence', () => {
  const registry = new NodeRegistry();

  runner.it('adds nodes, duplicates, and removes with cascading connections', () => {
    const model = new GraphModel();
    const n1 = model.addNode('core.start', registry.get('core.start'), 100, 100);
    const n2 = model.addNode('game.dice', registry.get('game.dice'), 400, 100);
    const conn = model.connect(n1.id, 'trigger', n2.id, 'trigger');
    runner.assertTrue(Boolean(conn));
    runner.assertEqual(model.connections.size, 1);

    // Duplicate wire prevented
    const dupConn = model.connect(n1.id, 'trigger', n2.id, 'trigger');
    runner.assertEqual(dupConn, null);

    // Duplicate node
    const n2Clone = model.duplicateNode(n2.id, registry);
    runner.assertEqual(model.nodes.size, 3);
    runner.assertTrue(n2Clone.id !== n2.id);

    // Cascade delete
    model.removeNode(n1.id);
    runner.assertEqual(model.connections.size, 0);
  });

  runner.it('serializes, deserializes, supports undo/redo, and auto-layouts', () => {
    const model = new GraphModel();
    model.metadata.title = 'Roundtrip Test';
    model.variables.gold = 50;
    const n1 = model.addNode('core.start', registry.get('core.start'), 50, 50);
    const n2 = model.addNode('game.dice', registry.get('game.dice'), 50, 50);
    model.connect(n1.id, 'trigger', n2.id, 'trigger');

    const json = model.serialize();
    const restored = new GraphModel();
    restored.deserialize(json, registry);
    runner.assertEqual(restored.metadata.title, 'Roundtrip Test');
    runner.assertEqual(restored.variables.gold, 50);
    runner.assertEqual(restored.nodes.size, 2);
    runner.assertEqual(restored.connections.size, 1);

    // Undo / Redo
    restored.addNode('util.constant', registry.get('util.constant'), 200, 200);
    runner.assertEqual(restored.nodes.size, 3);
    runner.assertTrue(restored.undo(registry));
    runner.assertEqual(restored.nodes.size, 2);
    runner.assertTrue(restored.redo(registry));
    runner.assertEqual(restored.nodes.size, 3);

    // Auto-layout separates topological columns
    restored.autoLayout();
    const rn1 = restored.nodes.get(n1.id);
    const rn2 = restored.nodes.get(n2.id);
    runner.assertTrue(rn2.x > rn1.x);
  });
});

// ----------------------------------------------------
// SUITE 4: Game Logic Engine & Conversation Memory
// ----------------------------------------------------
runner.describe('Game Logic Engine & RPG Dice', () => {
  runner.it('rolls standard polyhedral dice and advantage/disadvantage', () => {
    const r1 = GameLogicEngine.rollDice('3d6+4');
    runner.assertEqual(r1.rolls.length, 3);
    runner.assertTrue(r1.total >= 7 && r1.total <= 22);

    const adv = GameLogicEngine.rollDice('2d20kh1');
    runner.assertEqual(adv.kept[0], Math.max(...adv.rolls));

    const dis = GameLogicEngine.rollDice('2d20kl1');
    runner.assertEqual(dis.kept[0], Math.min(...dis.rolls));
  });

  runner.it('evaluates all comparison operators', () => {
    runner.assertTrue(GameLogicEngine.evaluateCondition(20, '>=', 15));
    runner.assertFalse(GameLogicEngine.evaluateCondition(10, '>', 15));
    runner.assertTrue(GameLogicEngine.evaluateCondition('Ancient Sword', 'contains', 'sword'));
    runner.assertTrue(GameLogicEngine.evaluateCondition('hello', 'not_contains', 'world'));
    runner.assertTrue(GameLogicEngine.evaluateCondition('HP: 42', 'regex_match', '\\d+'));
  });

  runner.it('manages sliding window conversation memory', () => {
    const mem = new ConversationMemory(3);
    mem.add('user', 'one');
    mem.add('assistant', 'two');
    mem.add('user', 'three');
    mem.add('assistant', 'four');
    const hist = mem.getHistory();
    runner.assertEqual(hist.length, 3);
    runner.assertEqual(hist[0].content, 'two');
    runner.assertEqual(hist[2].content, 'four');
  });
});

// ----------------------------------------------------
// SUITE 5: Universal LLM Client & End-to-End Runtime
// ----------------------------------------------------
runner.describe('Universal LLM Client & End-to-End Runtime', () => {
  runner.it('interpolates mustache templates and extracts JSON', () => {
    const client = new UniversalLLMClient();
    const out = client.renderTemplate('Hero {{player.name}} has {{stats.hp}} HP', {
      player: { name: 'Aria' },
      stats: { hp: 90 }
    });
    runner.assertEqual(out, 'Hero Aria has 90 HP');

    const parsed = client.extractJSON('Here is JSON:\n```json\n{"hp_delta": -5, "ok": true}\n```');
    runner.assertDeepEqual(parsed, { hp_delta: -5, ok: true });
  });

  runner.it('executes a full node pipeline (Start -> Dice -> Prompt -> Mock LLM -> Var Set)', async () => {
    const registry = new NodeRegistry();
    const model = new GraphModel();
    const client = new UniversalLLMClient();
    model.variables.turn = 0;

    const start = model.addNode('core.start', registry.get('core.start'), 0, 0);
    const dice = model.addNode('game.dice', registry.get('game.dice'), 200, 0);
    const prompt = model.addNode('llm.prompt', registry.get('llm.prompt'), 400, 0);
    const llm = model.addNode('llm.universal', registry.get('llm.universal'), 600, 0);
    const inc = model.addNode('game.var_set', registry.get('game.var_set'), 800, 0);
    inc.properties.name = 'turn';
    inc.properties.operation = 'add';
    inc.properties.amount = '1';

    model.connect(start.id, 'trigger', dice.id, 'trigger');
    model.connect(dice.id, 'summary', prompt.id, 'b');
    model.connect(dice.id, 'trigger', llm.id, 'trigger');
    model.connect(prompt.id, 'prompt', llm.id, 'prompt');
    model.connect(llm.id, 'onComplete', inc.id, 'trigger');

    const runtime = new GraphRuntime(model, registry, client, null);
    await runtime.runGraph();

    runner.assertEqual(model.variables.turn, 1);
    const textOut = llm.outputs.get('text').value;
    runner.assertTrue(typeof textOut === 'string' && textOut.length > 20);
  });
});

// ----------------------------------------------------
// SUITE 6: Starter Templates & Standalone HTML Bundler
// ----------------------------------------------------
runner.describe('Templates & Standalone HTML Bundler', () => {
  const registry = new NodeRegistry();

  runner.it('verifies all 6 starter templates deserialize cleanly', () => {
    const keys = ['template_rpg', 'template_chat', 'template_debate', 'template_story', 'template_decision', 'template_decision_guardrail'];
    for (const key of keys) {
      const tpl = ProjectTemplates[key];
      runner.assertTrue(Boolean(tpl), `Template ${key} exists`);
      const model = new GraphModel();
      model.deserialize(tpl, registry);
      runner.assertTrue(model.nodes.size >= 5, `${key} has nodes`);
      runner.assertTrue(model.connections.size >= 4, `${key} has connections`);
    }
  });

  runner.it('generates a self-contained playable standalone HTML bundle', () => {
    const model = new GraphModel();
    model.deserialize(ProjectTemplates.template_rpg, registry);
    const storage = new ProjectStorage(model, registry);
    const html = storage.generateStandaloneHTML();
    runner.assertTrue(html.includes('<!DOCTYPE html>'));
    runner.assertTrue(html.includes('Fantasy RPG Adventure'));
    runner.assertTrue(html.includes('async function execNode'));
    runner.assertTrue(html.includes('llm.decision_router'));
  });
});

// ----------------------------------------------------
// SUITE 7: Decision Models (gemini-decision-2, OpenRouter, simple-jev, Mock)
// ----------------------------------------------------
runner.describe('Decision Models (System One)', () => {
  runner.it('parses human-friendly and JSON decision criteria and resolves Simple Jev URLs', () => {
    const client = new UniversalLLMClient();

    const choiceCrit = client.parseDecisionCriteria('choice', 'billing: Refunds and invoices\ntechnical: Crashes\ngeneral');
    runner.assertDeepEqual(choiceCrit, {
      billing: 'Refunds and invoices',
      technical: 'Crashes',
      general: ''
    });

    const scoreCrit = client.parseDecisionCriteria('score', 'Low\nMedium\nCritical');
    runner.assertDeepEqual(scoreCrit, ['Low', 'Medium', 'Critical']);

    const noulCrit = client.parseDecisionCriteria('noul', 'true: Explicitly asks for refund\nfalse: No refund requested');
    runner.assertDeepEqual(noulCrit, {
      true: 'Explicitly asks for refund',
      false: 'No refund requested'
    });

    runner.assertEqual(client.resolveSimpleJevEndpoint('http://127.0.0.1:8000'), 'http://127.0.0.1:8000/v1/classifier');
    runner.assertEqual(client.resolveSimpleJevEndpoint('http://127.0.0.1:8000/v1'), 'http://127.0.0.1:8000/v1/classifier');
    runner.assertEqual(client.resolveSimpleJevEndpoint('https://api.featherless.ai/v1/classifier'), 'https://api.featherless.ai/v1/classifier');
    runner.assertEqual(client.resolveSimpleJevEndpoint('http://127.0.0.1:8000/v1/systemone'), 'http://127.0.0.1:8000/v1/systemone');
  });

  runner.it('scrubs Simple Jev and Featherless keys during project export', () => {
    const clean = Sanitizer.scrubSensitiveKeys({
      simpleJevApiKey: 'fl-secret-key',
      featherlessKey: 'fl-other-key',
      simpleJevUrl: 'http://127.0.0.1:8000/v1/classifier'
    });
    runner.assertEqual(clean.simpleJevApiKey, undefined);
    runner.assertEqual(clean.featherlessKey, undefined);
    runner.assertEqual(clean.simpleJevUrl, 'http://127.0.0.1:8000/v1/classifier');
  });

  runner.it('evaluates noul, choice, and score questions offline with Offline Mock Decision Simulator', async () => {
    const client = new UniversalLLMClient();
    const res = await client.decide({
      provider: 'mock',
      state: 'I was charged twice on my invoice and urgently need a refund right now!',
      questions: {
        wants_refund: {
          type: 'noul',
          instructions: 'Does the customer request a refund?',
          criteria: { true: 'Asks for refund or money back', false: 'General inquiry' }
        },
        team: {
          type: 'choice',
          instructions: 'Which support team should handle this?',
          criteria: {
            billing: 'Payments, double charges, invoices, refunds',
            technical: 'Bugs, crashes, server errors',
            general: 'General questions'
          }
        },
        urgency: {
          type: 'score',
          instructions: 'How urgent is this ticket?',
          criteria: ['Routine', 'Important', 'Critical']
        }
      }
    });

    runner.assertEqual(res.provider, 'mock');
    runner.assertEqual(res.usage.output_tokens, 0);
    runner.assertTrue(res.answers.wants_refund.noul > 0.5, 'refund noul should be > 0.5');
    runner.assertEqual(res.answers.team.choice, 'billing');
    runner.assertTrue(res.answers.team.confidence > 0.4, 'billing confidence should dominate');
    runner.assertTrue(res.answers.urgency.score > 1.0, 'urgent refund should score above 1.0');
    runner.assertEqual(res.answers.urgency.legend['2'], 'Critical');
  });

  runner.it('formats exact wire payloads for gemini-decision-2, OpenRouter Decisions, and simple-jev', async () => {
    const client = new UniversalLLMClient();
    client.settings.geminiKey = 'test-gemini-key';
    client.settings.openRouterKey = 'test-or-key';
    client.settings.simpleJevApiKey = 'test-jev-key';
    client.settings.mockFallback = false;

    const captured = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      captured.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      if (url.includes('generativelanguage.googleapis.com/v1beta/decisions')) {
        return {
          ok: true,
          json: async () => ({
            answers: {
              is_damaged: { type: 'noul', noul: 0.997, confidence: 0.997 }
            },
            usage: { total_input_tokens: 42, total_output_tokens: 0 }
          })
        };
      }
      if (url.includes('openrouter.ai/api/v1/decisions')) {
        return {
          ok: true,
          json: async () => ({
            model: 'google/gemini-decision-2',
            answers: {
              route: { type: 'choice', choice: 'billing', confidence: 0.91, probabilities: { billing: 0.91, tech: 0.09 } }
            }
          })
        };
      }
      return {
        ok: true,
        json: async () => ({
          model: 'featherless-ai/Qwen3.6-35B-A3B-classifier',
          answers: {
            refund: { type: 'noul', noul: 0.92 }
          },
          usage: { input_tokens: 80, output_tokens: 1 }
        })
      };
    };

    try {
      // 1. Google Gemini Decisions API (gemini-decision-2)
      const gRes = await client.decide({
        provider: 'gemini_decision',
        state: 'The mug arrived cracked.',
        questions: {
          is_damaged: {
            type: 'noul',
            instructions: 'Did the item arrive damaged?',
            criteria: { true: 'Broken or cracked', false: 'Intact' }
          }
        }
      });
      runner.assertEqual(captured[0].url, 'https://generativelanguage.googleapis.com/v1beta/decisions');
      runner.assertEqual(captured[0].headers['x-goog-api-key'], 'test-gemini-key');
      runner.assertEqual(captured[0].body.model, 'gemini-decision-2');
      runner.assertEqual(captured[0].body.input, 'The mug arrived cracked.');
      runner.assertEqual(captured[0].body.questions.is_damaged.criteria.true_description, 'Broken or cracked');
      // Full [0, 1] range preserved (not clamped to 0.99)
      runner.assertApprox(gRes.answers.is_damaged.noul, 0.997, 0.0001);

      // 2. OpenRouter Decisions API
      const orRes = await client.decide({
        provider: 'openrouter_decision',
        state: 'Refund my double charge.',
        questions: {
          route: { type: 'choice', instructions: 'Route ticket', criteria: { billing: 'Payments', tech: 'Bugs' } }
        }
      });
      runner.assertEqual(captured[1].url, 'https://openrouter.ai/api/v1/decisions');
      runner.assertEqual(captured[1].headers['Authorization'], 'Bearer test-or-key');
      runner.assertEqual(captured[1].body.model, 'google/gemini-decision-2');
      runner.assertEqual(captured[1].body.state, 'Refund my double charge.');
      runner.assertEqual(orRes.answers.route.choice, 'billing');

      // 3. Simple Jev Public Demo (no auth header, confidence auto-derived for noul)
      const jevRes = await client.decide({
        provider: 'simple_jev_demo',
        state: 'Please refund my order.',
        questions: {
          refund: { type: 'noul', instructions: 'Requests refund?' }
        }
      });
      runner.assertEqual(captured[2].url, 'https://simple-jev-demo-api.featherless.ai/v1/classifier');
      runner.assertEqual(captured[2].headers['Authorization'], undefined);
      runner.assertEqual(captured[2].body.model, 'featherless-ai/Qwen3.6-35B-A3B-classifier');
      runner.assertApprox(jevRes.answers.refund.confidence, 0.92, 0.0001);

      // 4. Guard against calling generative Gemini endpoint with gemini-decision-2
      let threwGuard = false;
      try {
        await client.callGemini({ model: 'gemini-decision-2', prompt: 'hi' });
      } catch (err) {
        threwGuard = err.message.includes('Decisions API');
      }
      runner.assertTrue(threwGuard, 'callGemini should reject gemini-decision-2 with a helpful message');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  runner.it('executes Decision Model Triage template end-to-end (Urgency Grader -> Decision Router -> HUD)', async () => {
    const registry = new NodeRegistry();
    const model = new GraphModel();
    const client = new UniversalLLMClient();
    model.deserialize(ProjectTemplates.template_decision, registry);

    const runtime = new GraphRuntime(model, registry, client, null);
    await runtime.handlePlayerFormSubmit('I was charged twice on my invoice and urgently need a refund!', 'node_4');

    runner.assertEqual(model.variables.handled_count, 1);
    runner.assertEqual(model.variables.last_route, 'Billing Queue');
    runner.assertTrue(Number(model.variables.confidence) > 0.4);
    runner.assertTrue(Number(model.variables.urgency_score) > 0.8);

    await runtime.handlePlayerFormSubmit('The app crashes with a fatal bug and server error on startup', 'node_4');
    runner.assertEqual(model.variables.handled_count, 2);
    runner.assertEqual(model.variables.last_route, 'Technical Queue');
  });

  runner.it('executes Decision Model Guardrail Gate template across both onPass (LLM) and onFail (Skip) branches', async () => {
    const registry = new NodeRegistry();
    const model = new GraphModel();
    const client = new UniversalLLMClient();
    model.deserialize(ProjectTemplates.template_decision_guardrail, registry);

    const runtime = new GraphRuntime(model, registry, client, null);

    // 1. Damaged item refund request -> onPass -> wakes Support Agent LLM
    await runtime.handlePlayerChoice('My mug arrived broken and damaged, please issue a refund', 0, 'node_4');
    runner.assertEqual(model.variables.approved_count, 1);
    runner.assertEqual(model.variables.blocked_count, 0);
    runner.assertEqual(model.variables.verdict, 'APPROVED (onPass)');
    runner.assertTrue(Number(model.variables.noul_prob) >= 0.55);
    runner.assertTrue(String(model.variables.output_text || '').length > 20);

    // 2. Friendly non-refund greeting -> onFail -> skips LLM (0 output tokens)
    await runtime.handlePlayerChoice('Just saying hello, everything works fine and I am happy', 1, 'node_4');
    runner.assertEqual(model.variables.approved_count, 1);
    runner.assertEqual(model.variables.blocked_count, 1);
    runner.assertEqual(model.variables.verdict, 'SKIPPED LLM (onFail)');
    runner.assertTrue(Number(model.variables.noul_prob) < 0.55);
    runner.assertTrue(String(model.variables.output_text || '').includes('LLM Skipped'));
  });
});

const res = await runner.runAll();
if (res.failed > 0) {
  process.exit(1);
}

