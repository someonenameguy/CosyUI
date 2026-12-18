/**
 * CosyUI v2 - Reactive Dual-Mode Graph Runtime
 * Supports trigger pulses, cached data pulls, live LLM token streaming to UI nodes,
 * AbortController cancellation, and live console tracing.
 */
import { Sanitizer } from '../utils/sanitizer.js';
import { globalEvents } from '../utils/event-bus.js';

export class ExecutionContext {
  constructor(runtime, signal = null) {
    this.runtime = runtime;
    this.signal = signal;
    this.tickCount = 0;
    this.maxTicks = 120;
    this.cachedValues = new Map();
    this.startedAt = Date.now();
  }

  tick() {
    if (this.signal?.aborted) {
      const err = new Error('Execution stopped by user.');
      err.name = 'AbortError';
      throw err;
    }
    this.tickCount++;
    if (this.tickCount > this.maxTicks) {
      throw new Error(`Loop guard triggered: exceeded ${this.maxTicks} execution steps.`);
    }
  }
}

export class GraphRuntime {
  constructor(model, registry, llmClient, playerBridge) {
    this.model = model;
    this.registry = registry;
    this.llmClient = llmClient;
    this.playerBridge = playerBridge;
    this.activeController = null;
    this.isRunning = false;

    // Player UI interaction bindings
    globalEvents.on('player:chat_sent', ({ text, nodeId }) => this.handlePlayerChat(text, nodeId));
    globalEvents.on('player:choice_selected', ({ choice, index, nodeId }) => this.handlePlayerChoice(choice, index, nodeId));
    globalEvents.on('player:item_clicked', ({ item, nodeId }) => this.handlePlayerItemClick(item, nodeId));
    globalEvents.on('player:form_submitted', ({ value, nodeId }) => this.handlePlayerFormSubmit(value, nodeId));
    globalEvents.on('player:button_clicked', ({ nodeId }) => this.handlePlayerButtonClick(nodeId));
    globalEvents.on('runtime:run_node', ({ nodeId }) => this.runFromNode(nodeId));
  }

  setRunningState(running) {
    this.isRunning = running;
    globalEvents.emit('runtime:state', { running });
  }

  stopExecution() {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    this.setRunningState(false);
    this.log('warn', 'Execution stopped.');
  }

  log(level, message, meta = null) {
    globalEvents.emit('runtime:log', {
      level,
      message,
      meta,
      time: new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
    });
  }

  async runWithContext(fn) {
    if (this.activeController) {
      this.activeController.abort();
    }
    const controller = new AbortController();
    this.activeController = controller;
    this.setRunningState(true);
    const ctx = new ExecutionContext(this, controller.signal);

    try {
      await fn(ctx);
    } catch (err) {
      if (err.name !== 'AbortError') {
        this.log('error', err.message);
      }
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
        this.setRunningState(false);
      }
    }
  }

  async runGraph() {
    const startNodes = [];
    for (const node of this.model.nodes.values()) {
      if (node.type === 'core.start') startNodes.push(node);
    }
    if (startNodes.length === 0) {
      for (const node of this.model.nodes.values()) {
        if (node.type === 'core.trigger' || node.type === 'ui.action_button') {
          startNodes.push(node);
          break;
        }
      }
    }
    if (startNodes.length === 0) {
      globalEvents.emit('toast', {
        type: 'info',
        message: 'Add a "Start" node (or click ▶ on any node) to run the graph.'
      });
      return;
    }

    this.log('info', `Running graph from ${startNodes.length} Start node(s)...`);
    await this.runWithContext(async (ctx) => {
      for (const startNode of startNodes) {
        await this.executeNodeTrigger(startNode.id, 'trigger', ctx);
      }
    });
  }

  async runFromNode(nodeId) {
    const node = this.model.nodes.get(nodeId);
    if (!node) return;
    this.log('info', `Running from node "${node.title}"`);
    await this.runWithContext(async (ctx) => {
      await this.executeNodeTrigger(nodeId, 'trigger', ctx);
    });
  }

  /**
   * Find downstream UI display nodes connected to an LLM node's output so we can stream live tokens!
   */
  findStreamingTargets(sourceNodeId, outputPortName = 'text') {
    const targets = [];
    for (const conn of this.model.connections.values()) {
      if (conn.fromNode === sourceNodeId && conn.fromPort === outputPortName) {
        const targetNode = this.model.nodes.get(conn.toNode);
        if (targetNode && (targetNode.type === 'ui.chatbox' || targetNode.type === 'ui.story')) {
          targets.push(targetNode);
        }
      }
    }
    return targets;
  }

  async executeNodeTrigger(nodeId, inPortName, ctx) {
    ctx.tick();

    const node = this.model.nodes.get(nodeId);
    if (!node) return;

    const def = this.registry.get(node.type);
    if (!def || !def.execute) return;

    globalEvents.emit('runtime:node_pulse', { nodeId: node.id });
    this.log('step', `→ ${node.title} (${inPortName || 'run'})`);

    const nodeScope = {
      nodeId: node.id,
      node,
      properties: { ...node.properties },
      signal: ctx.signal,
      log: (msg, level = 'info') => this.log(level, `[${node.title}] ${msg}`),
      getInputValue: async (portName) => {
        return await this.resolveInputValue(node, portName, ctx);
      },
      setOutputValue: (portName, val) => {
        const outPort = node.outputs.get(portName);
        if (outPort) {
          outPort.value = val;
        }
        ctx.cachedValues.set(`${node.id}_${portName}`, val);
      },
      getVariable: (name) => this.model.variables[name],
      getAllVariables: () => ({ ...this.model.variables }),
      setVariable: (name, val) => {
        this.model.variables[name] = val;
        globalEvents.emit('variable:changed', { name, value: val });
      },
      llmClient: this.llmClient,
      playerBridge: this.playerBridge,
      getStreamingTargets: (outPortName) => this.findStreamingTargets(node.id, outPortName),
      trigger: async (outPortName) => {
        const outConns = this.model.getOutputConnections(node.id, outPortName);
        for (const conn of outConns) {
          globalEvents.emit('runtime:cable_pulse', { connId: conn.id });
          await this.executeNodeTrigger(conn.toNode, conn.toPort, ctx);
        }
      }
    };

    try {
      await def.execute(nodeScope, inPortName, ctx);
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      globalEvents.emit('runtime:node_error', { nodeId: node.id, error: err.message });
      this.log('error', `${node.title}: ${err.message}`);
      globalEvents.emit('toast', { type: 'error', message: `Error in ${node.title}: ${err.message}` });
    }
  }

  async resolveInputValue(node, portName, ctx) {
    const conn = this.model.getInputConnection(node.id, portName);
    const inPort = node.inputs.get(portName);

    if (!conn) {
      if (node.properties[portName] !== undefined) {
        return node.properties[portName];
      }
      return inPort ? inPort.value : null;
    }

    const srcNode = this.model.nodes.get(conn.fromNode);
    if (!srcNode) return inPort?.value ?? null;

    const srcPort = srcNode.outputs.get(conn.fromPort);
    if (!srcPort) return inPort?.value ?? null;

    const srcDef = this.registry.get(srcNode.type);
    if (srcDef && srcDef.evaluate) {
      const cacheKey = `${srcNode.id}_${srcPort.name}`;
      if (ctx.cachedValues.has(cacheKey)) {
        return Sanitizer.coerceValue(ctx.cachedValues.get(cacheKey), inPort?.type || 'any');
      }

      const scope = {
        nodeId: srcNode.id,
        node: srcNode,
        properties: { ...srcNode.properties },
        getInputValue: (pName) => this.resolveInputValue(srcNode, pName, ctx),
        getVariable: (name) => this.model.variables[name],
        getAllVariables: () => ({ ...this.model.variables }),
        llmClient: this.llmClient
      };

      const computedValues = await srcDef.evaluate(scope, ctx);
      if (computedValues && typeof computedValues === 'object') {
        for (const [outName, val] of Object.entries(computedValues)) {
          const p = srcNode.outputs.get(outName);
          if (p) p.value = val;
          ctx.cachedValues.set(`${srcNode.id}_${outName}`, val);
        }
      }
    }

    return Sanitizer.coerceValue(srcPort.value, inPort?.type || 'any');
  }

  // --- Player UI Trigger Handlers ---

  async handlePlayerChat(text, nodeId) {
    this.log('info', `Player chat: "${text.slice(0, 60)}"`);
    await this.runWithContext(async (ctx) => {
      const targets = nodeId
        ? [this.model.nodes.get(nodeId)].filter(Boolean)
        : Array.from(this.model.nodes.values()).filter(n => n.type === 'ui.chatbox');

      for (const node of targets) {
        const msgPort = node.outputs.get('message');
        if (msgPort) msgPort.value = text;
        ctx.cachedValues.set(`${node.id}_message`, text);
        globalEvents.emit('runtime:node_pulse', { nodeId: node.id });

        const outConns = this.model.getOutputConnections(node.id, 'onMessage');
        for (const conn of outConns) {
          globalEvents.emit('runtime:cable_pulse', { connId: conn.id });
          await this.executeNodeTrigger(conn.toNode, conn.toPort, ctx);
        }
      }
    });
  }

  async handlePlayerChoice(choice, index, nodeId) {
    this.log('info', `Choice selected: "${choice}"`);
    await this.runWithContext(async (ctx) => {
      const node = this.model.nodes.get(nodeId);
      if (!node) return;
      const selPort = node.outputs.get('selected');
      if (selPort) selPort.value = choice;
      const idxPort = node.outputs.get('index');
      if (idxPort) idxPort.value = index;
      ctx.cachedValues.set(`${node.id}_selected`, choice);
      ctx.cachedValues.set(`${node.id}_index`, index);
      globalEvents.emit('runtime:node_pulse', { nodeId: node.id });

      const outConns = this.model.getOutputConnections(node.id, 'onSelect');
      for (const conn of outConns) {
        globalEvents.emit('runtime:cable_pulse', { connId: conn.id });
        await this.executeNodeTrigger(conn.toNode, conn.toPort, ctx);
      }
    });
  }

  async handlePlayerItemClick(item, nodeId) {
    this.log('info', `Inventory item used: "${item}"`);
    await this.runWithContext(async (ctx) => {
      const node = this.model.nodes.get(nodeId);
      if (!node) return;
      const itemPort = node.outputs.get('item');
      if (itemPort) itemPort.value = item;
      ctx.cachedValues.set(`${node.id}_item`, item);
      globalEvents.emit('runtime:node_pulse', { nodeId: node.id });

      const outConns = this.model.getOutputConnections(node.id, 'onUse');
      for (const conn of outConns) {
        globalEvents.emit('runtime:cable_pulse', { connId: conn.id });
        await this.executeNodeTrigger(conn.toNode, conn.toPort, ctx);
      }
    });
  }

  async handlePlayerFormSubmit(value, nodeId) {
    this.log('info', `Form submitted: "${String(value).slice(0, 60)}"`);
    await this.runWithContext(async (ctx) => {
      const node = this.model.nodes.get(nodeId);
      if (!node) return;
      const valPort = node.outputs.get('value');
      if (valPort) valPort.value = value;
      ctx.cachedValues.set(`${node.id}_value`, value);
      globalEvents.emit('runtime:node_pulse', { nodeId: node.id });

      const outConns = this.model.getOutputConnections(node.id, 'onSubmit');
      for (const conn of outConns) {
        globalEvents.emit('runtime:cable_pulse', { connId: conn.id });
        await this.executeNodeTrigger(conn.toNode, conn.toPort, ctx);
      }
    });
  }

  async handlePlayerButtonClick(nodeId) {
    const node = this.model.nodes.get(nodeId);
    if (!node) return;
    this.log('info', `Action button clicked: "${node.properties.label || node.title}"`);
    await this.runWithContext(async (ctx) => {
      globalEvents.emit('runtime:node_pulse', { nodeId: node.id });
      const outConns = this.model.getOutputConnections(node.id, 'onClick');
      for (const conn of outConns) {
        globalEvents.emit('runtime:cable_pulse', { connId: conn.id });
        await this.executeNodeTrigger(conn.toNode, conn.toPort, ctx);
      }
    });
  }
}
