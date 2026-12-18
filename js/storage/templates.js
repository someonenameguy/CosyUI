/**
 * CosyUI v2 - Starter Templates
 * 4 complete, non-overlapping, immediately playable templates with natural top-to-bottom Player UI ordering.
 */
export const ProjectTemplates = {
  template_rpg: {
    metadata: {
      title: 'Fantasy RPG Adventure',
      description: 'Tabletop RPG with custom parchment theme, HP bar, HUD, dice rolls, inventory, and LLM Dungeon Master.',
      version: '2.0.0'
    },
    variables: {
      hp: 85,
      gold: 40,
      turn: 1,
      inventory: ['Iron Sword', 'Health Potion', 'Ancient Torch']
    },
    nodes: [
      {
        id: 'node_1',
        type: 'ui.theme',
        title: 'UI Theme & Layout',
        x: 48, y: 48, width: 255,
        properties: { theme: 'parchment', accentColor: '#e5a93c', fontStyle: 'serif', layout: 'stack' }
      },
      {
        id: 'node_2',
        type: 'ui.header',
        title: 'UI Header Banner',
        x: 368, y: 48, width: 255,
        properties: { title: 'The Sunken Sanctum', subtitle: 'Node-Powered LLM Tabletop RPG', badge: 'Encounter' }
      },
      {
        id: 'node_3',
        type: 'ui.stat_bar',
        title: 'Health Bar',
        x: 48, y: 400, width: 255,
        properties: { label: 'Health Points', variableName: 'hp', value: 85, max: 100, style: 'hp' }
      },
      {
        id: 'node_4',
        type: 'ui.variable_display',
        title: 'Hero HUD',
        x: 48, y: 800, width: 255,
        properties: { title: 'Character Status', variables: 'gold, turn' }
      },
      {
        id: 'node_5',
        type: 'ui.story',
        title: 'Adventure Chronicle',
        x: 1120, y: 460, width: 270,
        properties: {
          title: 'Dungeon Master',
          text: 'Torchlight flickers across the **Sunken Sanctum**. An obsidian guardian blocks the vaulted doorway, its runes pulsing faintly.\n\n*Pick an action below or use an item from your pack!*',
          appendMode: false
        }
      },
      {
        id: 'node_6',
        type: 'ui.choice_buttons',
        title: 'Player Choices',
        x: 368, y: 520, width: 265,
        properties: {
          title: 'Choose Your Move',
          choices: ['Strike the obsidian guardian', 'Inspect the glowing altar runes', 'Cast a protective ward']
        }
      },
      {
        id: 'node_7',
        type: 'ui.inventory',
        title: 'Adventurer Pack',
        x: 368, y: 864, width: 265,
        properties: { title: 'Inventory (Click to Use)', variableName: 'inventory', items: ['Iron Sword', 'Health Potion', 'Ancient Torch'] }
      },
      {
        id: 'node_8',
        type: 'game.dice',
        title: 'D20 Skill Check',
        x: 720, y: 48, width: 245,
        properties: { formula: '1d20+2' }
      },
      {
        id: 'node_9',
        type: 'llm.prompt',
        title: 'DM Prompt Builder',
        x: 720, y: 288, width: 275,
        properties: {
          template: 'Player action: {{a}}\nDice check: {{b}}\nCurrent HP: {{var.hp}}, Gold: {{var.gold}}\nNarrate the dramatic outcome.'
        }
      },
      {
        id: 'node_10',
        type: 'llm.universal',
        title: 'Dungeon Master LLM',
        x: 720, y: 560, width: 300,
        properties: {
          provider: 'default',
          model: 'gpt-4o-mini',
          temperature: 0.8,
          systemPrompt: 'You are a vivid fantasy RPG Dungeon Master. Respond in 2 concise paragraphs with markdown.'
        }
      },
      {
        id: 'node_11',
        type: 'game.var_set',
        title: 'Advance Turn',
        x: 1120, y: 840, width: 255,
        properties: { name: 'turn', operation: 'add', amount: '1' }
      },
      {
        id: 'node_12',
        type: 'game.var_set',
        title: 'Heal on Item Use',
        x: 720, y: 980, width: 255,
        properties: { name: 'hp', operation: 'add', amount: '15' }
      }
    ],
    connections: [
      { id: 'conn_1', fromNode: 'node_6', fromPort: 'onSelect', toNode: 'node_8', toPort: 'trigger' },
      { id: 'conn_2', fromNode: 'node_6', fromPort: 'selected', toNode: 'node_9', toPort: 'a' },
      { id: 'conn_3', fromNode: 'node_8', fromPort: 'summary', toNode: 'node_9', toPort: 'b' },
      { id: 'conn_4', fromNode: 'node_8', fromPort: 'trigger', toNode: 'node_10', toPort: 'trigger' },
      { id: 'conn_5', fromNode: 'node_9', fromPort: 'prompt', toNode: 'node_10', toPort: 'prompt' },
      { id: 'conn_6', fromNode: 'node_10', fromPort: 'onComplete', toNode: 'node_5', toPort: 'trigger' },
      { id: 'conn_7', fromNode: 'node_10', fromPort: 'text', toNode: 'node_5', toPort: 'text' },
      { id: 'conn_8', fromNode: 'node_5', fromPort: 'trigger', toNode: 'node_11', toPort: 'trigger' },
      { id: 'conn_9', fromNode: 'node_7', fromPort: 'onUse', toNode: 'node_12', toPort: 'trigger' }
    ]
  },

  template_chat: {
    metadata: {
      title: 'AI Chat Studio + Memory',
      description: 'Clean streaming LLM chat interface with conversation memory and custom system prompt.',
      version: '2.0.0'
    },
    variables: {},
    nodes: [
      {
        id: 'node_1',
        type: 'ui.theme',
        title: 'UI Theme & Layout',
        x: 48, y: 48, width: 255,
        properties: { theme: 'cosy-dark', accentColor: '#8b5cf6', fontStyle: 'sans', layout: 'stack' }
      },
      {
        id: 'node_2',
        type: 'ui.header',
        title: 'Studio Header',
        x: 368, y: 48, width: 260,
        properties: { title: 'Cosy Chat Studio', subtitle: 'Streaming LLM Pipeline with Sliding Memory', badge: 'Live' }
      },
      {
        id: 'node_3',
        type: 'ui.chatbox',
        title: 'Interactive Chat',
        x: 368, y: 368, width: 270,
        properties: {
          title: 'Assistant',
          welcomeMessage: 'Welcome to **Cosy Chat Studio**! Ask me anything to test your connected LLM pipeline.',
          placeholder: 'Ask a question or give a prompt...'
        }
      },
      {
        id: 'node_4',
        type: 'llm.universal',
        title: 'Universal LLM',
        x: 720, y: 48, width: 300,
        properties: {
          provider: 'default',
          model: 'gpt-4o-mini',
          temperature: 0.7,
          systemPrompt: 'You are a helpful, clear, and friendly AI assistant.'
        }
      },
      {
        id: 'node_5',
        type: 'llm.memory',
        title: 'Conversation Memory',
        x: 720, y: 512, width: 265,
        properties: { maxMessages: 16 }
      }
    ],
    connections: [
      { id: 'conn_1', fromNode: 'node_3', fromPort: 'onMessage', toNode: 'node_4', toPort: 'trigger' },
      { id: 'conn_2', fromNode: 'node_3', fromPort: 'message', toNode: 'node_4', toPort: 'prompt' },
      { id: 'conn_3', fromNode: 'node_5', fromPort: 'history', toNode: 'node_4', toPort: 'history' },
      { id: 'conn_4', fromNode: 'node_4', fromPort: 'onComplete', toNode: 'node_3', toPort: 'trigger' },
      { id: 'conn_5', fromNode: 'node_4', fromPort: 'text', toNode: 'node_3', toPort: 'reply' },
      { id: 'conn_6', fromNode: 'node_4', fromPort: 'onComplete', toNode: 'node_5', toPort: 'trigger' },
      { id: 'conn_7', fromNode: 'node_3', fromPort: 'message', toNode: 'node_5', toPort: 'userMsg' },
      { id: 'conn_8', fromNode: 'node_4', fromPort: 'text', toNode: 'node_5', toPort: 'assistantMsg' }
    ]
  },

  template_debate: {
    metadata: {
      title: 'Multi-Agent AI Debate',
      description: 'Two AI agents (Pro & Con) debate any topic entered in the UI, followed by a Moderator synthesis.',
      version: '2.0.0'
    },
    variables: { topic: 'Are visual node editors better than code for AI workflows?' },
    nodes: [
      {
        id: 'node_1',
        type: 'ui.theme',
        title: 'UI Theme',
        x: 48, y: 48, width: 250,
        properties: { theme: 'emerald', accentColor: '#10b981', fontStyle: 'sans', layout: 'stack' }
      },
      {
        id: 'node_2',
        type: 'ui.header',
        title: 'Arena Banner',
        x: 368, y: 48, width: 260,
        properties: { title: 'AI Debate Arena', subtitle: 'Pro Agent → Con Agent → Moderator', badge: 'Multi-Agent' }
      },
      {
        id: 'node_3',
        type: 'ui.input_form',
        title: 'Debate Topic Input',
        x: 368, y: 368, width: 260,
        properties: { label: 'Enter a Debate Topic', placeholder: 'e.g. Should AI run locally?', buttonText: 'Start Debate' }
      },
      {
        id: 'node_4',
        type: 'llm.mock',
        title: 'Agent A (Advocate)',
        x: 704, y: 48, width: 260,
        properties: { persona: 'debate_pro' }
      },
      {
        id: 'node_5',
        type: 'llm.mock',
        title: 'Agent B (Skeptic)',
        x: 704, y: 320, width: 260,
        properties: { persona: 'debate_con' }
      },
      {
        id: 'node_6',
        type: 'llm.mock',
        title: 'Moderator',
        x: 704, y: 592, width: 260,
        properties: { persona: 'debate_moderator' }
      },
      {
        id: 'node_7',
        type: 'ui.story',
        title: 'Debate Transcript',
        x: 1056, y: 464, width: 270,
        properties: {
          title: 'Live Debate Transcript',
          text: 'Enter any topic above and click **Start Debate** to watch 3 chained AI agents respond in sequence!',
          appendMode: true
        }
      }
    ],
    connections: [
      { id: 'conn_1', fromNode: 'node_3', fromPort: 'onSubmit', toNode: 'node_4', toPort: 'trigger' },
      { id: 'conn_2', fromNode: 'node_3', fromPort: 'value', toNode: 'node_4', toPort: 'context' },
      { id: 'conn_3', fromNode: 'node_4', fromPort: 'trigger', toNode: 'node_7', toPort: 'trigger' },
      { id: 'conn_4', fromNode: 'node_4', fromPort: 'narrative', toNode: 'node_7', toPort: 'text' },
      { id: 'conn_5', fromNode: 'node_4', fromPort: 'trigger', toNode: 'node_5', toPort: 'trigger' },
      { id: 'conn_6', fromNode: 'node_4', fromPort: 'narrative', toNode: 'node_5', toPort: 'context' },
      { id: 'conn_7', fromNode: 'node_5', fromPort: 'trigger', toNode: 'node_7', toPort: 'trigger' },
      { id: 'conn_8', fromNode: 'node_5', fromPort: 'narrative', toNode: 'node_7', toPort: 'text' },
      { id: 'conn_9', fromNode: 'node_5', fromPort: 'trigger', toNode: 'node_6', toPort: 'trigger' },
      { id: 'conn_10', fromNode: 'node_5', fromPort: 'narrative', toNode: 'node_6', toPort: 'context' },
      { id: 'conn_11', fromNode: 'node_6', fromPort: 'trigger', toNode: 'node_7', toPort: 'trigger' },
      { id: 'conn_12', fromNode: 'node_6', fromPort: 'narrative', toNode: 'node_7', toPort: 'text' }
    ]
  },

  template_story: {
    metadata: {
      title: 'Sci-Fi Ship Terminal',
      description: 'Cyberpunk terminal interface with Hull & Oxygen bars, custom command input, and ship AI computer.',
      version: '2.0.0'
    },
    variables: {
      hull: 78,
      oxygen: 92,
      sector: 'Orion-7B'
    },
    nodes: [
      {
        id: 'node_1',
        type: 'ui.theme',
        title: 'Neon Terminal Theme',
        x: 48, y: 48, width: 255,
        properties: { theme: 'cyberpunk', accentColor: '#00f0ff', fontStyle: 'mono', layout: 'stack' }
      },
      {
        id: 'node_2',
        type: 'ui.header',
        title: 'Ship Header',
        x: 368, y: 48, width: 255,
        properties: { title: 'USCSS AETHER // CORE', subtitle: 'Deep Space Telemetry & Command Console', badge: 'ALERT' }
      },
      {
        id: 'node_3',
        type: 'ui.stat_bar',
        title: 'Hull Integrity',
        x: 48, y: 400, width: 255,
        properties: { label: 'Hull Integrity', variableName: 'hull', value: 78, max: 100, style: 'shield' }
      },
      {
        id: 'node_4',
        type: 'ui.stat_bar',
        title: 'Oxygen Reserve',
        x: 48, y: 780, width: 255,
        properties: { label: 'O2 Reserve', variableName: 'oxygen', value: 92, max: 100, style: 'mana' }
      },
      {
        id: 'node_5',
        type: 'ui.story',
        title: 'Telemetry Feed',
        x: 1088, y: 320, width: 270,
        properties: {
          title: 'MAINFRAME OUTPUT',
          text: 'SYSTEM ONLINE. An unknown distress beacon is pulsing in **Sector Orion-7B**.\n\nEnter a directive below to query the Ship AI.',
          appendMode: false
        }
      },
      {
        id: 'node_6',
        type: 'ui.input_form',
        title: 'Bridge Command Input',
        x: 368, y: 460, width: 260,
        properties: { label: 'BRIDGE DIRECTIVE', placeholder: 'e.g. Scan beacon, reroute reactor power...', buttonText: 'EXECUTE' }
      },
      {
        id: 'node_7',
        type: 'llm.universal',
        title: 'Ship AI Core',
        x: 720, y: 240, width: 295,
        properties: {
          provider: 'default',
          model: 'gpt-4o-mini',
          temperature: 0.6,
          systemPrompt: 'You are a terse sci_fi derelict ship computer AI. Respond in tactical telemetry format.'
        }
      }
    ],
    connections: [
      { id: 'conn_1', fromNode: 'node_6', fromPort: 'onSubmit', toNode: 'node_7', toPort: 'trigger' },
      { id: 'conn_2', fromNode: 'node_6', fromPort: 'value', toNode: 'node_7', toPort: 'prompt' },
      { id: 'conn_3', fromNode: 'node_7', fromPort: 'onComplete', toNode: 'node_5', toPort: 'trigger' },
      { id: 'conn_4', fromNode: 'node_7', fromPort: 'text', toNode: 'node_5', toPort: 'text' }
    ]
  },

  template_decision: {
    metadata: {
      title: 'Decision Model Triage Router',
      description: 'Zero-output-token semantic routing and rubric urgency scoring powered by Decision Models (gemini-decision-2, simple-jev, or Offline Mock).',
      version: '2.0.0'
    },
    variables: {
      last_route: '—',
      confidence: '—',
      urgency_score: '—',
      handled_count: 0
    },
    nodes: [
      {
        id: 'node_1',
        type: 'ui.theme',
        title: 'Emerald Triage Theme',
        x: 48, y: 48, width: 255,
        properties: { theme: 'emerald', accentColor: '#10b981', fontStyle: 'sans', layout: 'stack' }
      },
      {
        id: 'node_2',
        type: 'ui.header',
        title: 'Triage Header',
        x: 368, y: 48, width: 265,
        properties: {
          title: 'System One Triage Desk',
          subtitle: 'Powered by Decision Models (gemini-decision-2 / simple-jev)',
          badge: '0 Output Tokens'
        }
      },
      {
        id: 'node_3',
        type: 'ui.variable_display',
        title: 'Decision Telemetry',
        x: 48, y: 384, width: 255,
        properties: { title: 'Live Decision Metrics', variables: 'last_route, confidence, urgency_score, handled_count' }
      },
      {
        id: 'node_4',
        type: 'ui.input_form',
        title: 'Incoming Request',
        x: 48, y: 592, width: 265,
        properties: {
          label: 'Customer Message / Event',
          placeholder: 'e.g. I was charged twice and need an urgent refund!',
          buttonText: 'Evaluate & Route'
        }
      },
      {
        id: 'node_5',
        type: 'llm.decision',
        title: 'Urgency Grader (score)',
        x: 368, y: 384, width: 315,
        properties: {
          provider: 'default',
          model: '',
          questionType: 'score',
          questionId: 'urgency',
          instructions: 'How urgent is this customer message?',
          criteria: 'Routine: Normal informational question or feedback\nImportant: Disruptive bug, login issue, or billing mistake\nCritical: Urgent outage, double charge, refund demand, or cancel threat',
          threshold: 0.45
        }
      },
      {
        id: 'node_6',
        type: 'game.var_set',
        title: 'Save Urgency Score',
        x: 752, y: 160, width: 250,
        properties: { name: 'urgency_score', operation: 'set', amount: '0' }
      },
      {
        id: 'node_7',
        type: 'llm.decision_router',
        title: 'Intent Router (choice)',
        x: 752, y: 416, width: 300,
        properties: {
          provider: 'default',
          model: '',
          instructions: 'Which support team should handle this message?',
          optionA: 'billing: Payments, charges, invoices, or refunds',
          optionB: 'technical: Bugs, crashes, errors, or outages',
          optionC: 'general: Product questions, feedback, or other',
          minConfidence: 0.4
        }
      },
      {
        id: 'node_8a',
        type: 'game.var_set',
        title: 'Route -> Billing',
        x: 1120, y: 80, width: 245,
        properties: { name: 'last_route', operation: 'set', amount: 'Billing Queue' }
      },
      {
        id: 'node_8b',
        type: 'game.var_set',
        title: 'Route -> Technical',
        x: 1120, y: 320, width: 245,
        properties: { name: 'last_route', operation: 'set', amount: 'Technical Queue' }
      },
      {
        id: 'node_8c',
        type: 'game.var_set',
        title: 'Route -> General',
        x: 1120, y: 560, width: 245,
        properties: { name: 'last_route', operation: 'set', amount: 'General Queue' }
      },
      {
        id: 'node_8d',
        type: 'game.var_set',
        title: 'Route -> Human Review',
        x: 1120, y: 800, width: 245,
        properties: { name: 'last_route', operation: 'set', amount: 'Human Review (Low Conf)' }
      },
      {
        id: 'node_9',
        type: 'game.var_set',
        title: 'Save Confidence',
        x: 1440, y: 240, width: 250,
        properties: { name: 'confidence', operation: 'set', amount: '0' }
      },
      {
        id: 'node_10',
        type: 'game.var_set',
        title: 'Increment Handled',
        x: 1440, y: 512, width: 250,
        properties: { name: 'handled_count', operation: 'add', amount: '1' }
      },
      {
        id: 'node_11',
        type: 'llm.prompt',
        title: 'Format Triage Summary',
        x: 1440, y: 784, width: 280,
        properties: {
          template: '### Decision Result\n\n- **Input**: {{a}}\n- **Assigned Queue**: **{{var.last_route}}**\n- **Router Confidence**: `{{var.confidence}}`\n- **Urgency Score (0–2)**: `{{var.urgency_score}}` ({{c}})\n- **Route Probabilities**: `{{b}}`\n\n*Tip: Open Settings (⚙) to switch between Offline Mock, Google `gemini-decision-2`, OpenRouter Decisions, or free `simple-jev` Demo!*'
        }
      },
      {
        id: 'node_12',
        type: 'ui.story',
        title: 'Triage Output',
        x: 1792, y: 448, width: 275,
        properties: {
          title: 'Decision Output',
          text: 'Submit a message above (e.g. *"I was charged twice on my invoice and want a refund"* or *"The app crashes with a 500 error"*) to watch the **Urgency Grader** and **Intent Router** score & route it with zero output tokens.',
          appendMode: false
        }
      }
    ],
    connections: [
      { id: 'conn_1', fromNode: 'node_4', fromPort: 'onSubmit', toNode: 'node_5', toPort: 'trigger' },
      { id: 'conn_2', fromNode: 'node_4', fromPort: 'value', toNode: 'node_5', toPort: 'state' },
      { id: 'conn_3', fromNode: 'node_5', fromPort: 'onComplete', toNode: 'node_6', toPort: 'trigger' },
      { id: 'conn_4', fromNode: 'node_5', fromPort: 'value', toNode: 'node_6', toPort: 'value' },
      { id: 'conn_5', fromNode: 'node_6', fromPort: 'trigger', toNode: 'node_7', toPort: 'trigger' },
      { id: 'conn_6', fromNode: 'node_4', fromPort: 'value', toNode: 'node_7', toPort: 'state' },
      { id: 'conn_7', fromNode: 'node_7', fromPort: 'routeA', toNode: 'node_8a', toPort: 'trigger' },
      { id: 'conn_8', fromNode: 'node_7', fromPort: 'routeB', toNode: 'node_8b', toPort: 'trigger' },
      { id: 'conn_9', fromNode: 'node_7', fromPort: 'routeC', toNode: 'node_8c', toPort: 'trigger' },
      { id: 'conn_10', fromNode: 'node_7', fromPort: 'lowConf', toNode: 'node_8d', toPort: 'trigger' },
      { id: 'conn_11', fromNode: 'node_8a', fromPort: 'trigger', toNode: 'node_9', toPort: 'trigger' },
      { id: 'conn_12', fromNode: 'node_8b', fromPort: 'trigger', toNode: 'node_9', toPort: 'trigger' },
      { id: 'conn_13', fromNode: 'node_8c', fromPort: 'trigger', toNode: 'node_9', toPort: 'trigger' },
      { id: 'conn_14', fromNode: 'node_8d', fromPort: 'trigger', toNode: 'node_9', toPort: 'trigger' },
      { id: 'conn_15', fromNode: 'node_7', fromPort: 'confidence', toNode: 'node_9', toPort: 'value' },
      { id: 'conn_16', fromNode: 'node_9', fromPort: 'trigger', toNode: 'node_10', toPort: 'trigger' },
      { id: 'conn_17', fromNode: 'node_10', fromPort: 'trigger', toNode: 'node_12', toPort: 'trigger' },
      { id: 'conn_18', fromNode: 'node_4', fromPort: 'value', toNode: 'node_11', toPort: 'a' },
      { id: 'conn_19', fromNode: 'node_7', fromPort: 'probabilities', toNode: 'node_11', toPort: 'b' },
      { id: 'conn_20', fromNode: 'node_5', fromPort: 'decision', toNode: 'node_11', toPort: 'c' },
      { id: 'conn_21', fromNode: 'node_11', fromPort: 'prompt', toNode: 'node_12', toPort: 'text' }
    ]
  }
};

