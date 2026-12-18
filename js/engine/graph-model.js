/**
 * CosyUI v2 - Graph Data Model
 * Manages Nodes, Ports, Connections, Variables, Undo/Redo History, and JSON Serialization.
 */
import { Sanitizer } from '../utils/sanitizer.js';
import { globalEvents } from '../utils/event-bus.js';

export class Port {
  constructor(name, label, type, direction, defaultValue = null) {
    this.name = name;
    this.label = label || name;
    this.type = type || 'any';
    this.direction = direction; // 'input' | 'output'
    this.value = defaultValue;
  }
}

export class GraphNode {
  constructor(id, type, definition, x = 100, y = 100) {
    this.id = id;
    this.type = type;
    this.definition = definition;
    this.title = definition.title || type;
    this.x = x;
    this.y = y;
    this.width = definition.width || 240;
    this.height = definition.height || 140;
    this.collapsed = false;
    this.properties = {};

    if (definition.properties) {
      for (const [key, propDef] of Object.entries(definition.properties)) {
        const defVal = propDef.default;
        this.properties[key] = Array.isArray(defVal)
          ? [...defVal]
          : (defVal && typeof defVal === 'object' ? { ...defVal } : (defVal !== undefined ? defVal : ''));
      }
    }

    this.inputs = new Map();
    this.outputs = new Map();

    if (definition.inputs) {
      for (const [name, pDef] of Object.entries(definition.inputs)) {
        this.inputs.set(name, new Port(name, pDef.label, pDef.type, 'input', pDef.default ?? null));
      }
    }

    if (definition.outputs) {
      for (const [name, pDef] of Object.entries(definition.outputs)) {
        this.outputs.set(name, new Port(name, pDef.label, pDef.type, 'output', pDef.default ?? null));
      }
    }
  }
}

export class Connection {
  constructor(id, fromNode, fromPort, toNode, toPort) {
    this.id = id;
    this.fromNode = fromNode;
    this.fromPort = fromPort;
    this.toNode = toNode;
    this.toPort = toPort;
  }
}

export class GraphModel {
  constructor() {
    this.metadata = {
      title: 'Untitled CosyUI Project',
      description: '',
      version: '2.0.0',
      updatedAt: new Date().toISOString()
    };
    this.nodes = new Map();
    this.connections = new Map();
    this.variables = {};
    this.initialVariables = {};

    this.history = [];
    this.historyIndex = -1;
    this.maxHistory = 50;
    this._nodeCounter = 1;
    this._connCounter = 1;
    this._suppressHistory = false;
  }

  generateNodeId() {
    let id;
    do {
      id = `node_${this._nodeCounter++}`;
    } while (this.nodes.has(id));
    return id;
  }

  generateConnId() {
    let id;
    do {
      id = `conn_${this._connCounter++}`;
    } while (this.connections.has(id));
    return id;
  }

  addNode(type, definition, x = 120, y = 120, customId = null) {
    if (!definition) return null;
    const id = customId || this.generateNodeId();
    const node = new GraphNode(id, type, definition, x, y);
    this.nodes.set(id, node);

    if (!this._suppressHistory) {
      this.pushHistorySnapshot();
    }
    globalEvents.emit('node:added', node);
    globalEvents.emit('graph:changed', { reason: 'node_added', nodeId: id });
    return node;
  }

  duplicateNode(nodeId, registry) {
    const src = this.nodes.get(nodeId);
    if (!src) return null;
    const def = registry.get(src.type) || src.definition;
    const clone = this.addNode(src.type, def, src.x + 36, src.y + 36);
    if (clone) {
      clone.title = src.title;
      clone.collapsed = src.collapsed;
      clone.properties = JSON.parse(JSON.stringify(src.properties));
      globalEvents.emit('node:updated', clone);
    }
    return clone;
  }

  removeNode(nodeId) {
    if (!this.nodes.has(nodeId)) return false;

    // Cascade delete attached connections
    for (const [connId, conn] of Array.from(this.connections.entries())) {
      if (conn.fromNode === nodeId || conn.toNode === nodeId) {
        this.connections.delete(connId);
        globalEvents.emit('connection:removed', connId);
      }
    }

    this.nodes.delete(nodeId);
    if (!this._suppressHistory) {
      this.pushHistorySnapshot();
    }
    globalEvents.emit('node:removed', nodeId);
    globalEvents.emit('graph:changed', { reason: 'node_removed', nodeId });
    return true;
  }

  getPort(nodeId, portName, direction = null) {
    const node = this.nodes.get(nodeId);
    if (!node) return null;
    if (direction === 'input') return node.inputs.get(portName) || null;
    if (direction === 'output') return node.outputs.get(portName) || null;
    return node.outputs.get(portName) || node.inputs.get(portName) || null;
  }

  connect(fromNodeId, fromPortName, toNodeId, toPortName) {
    if (fromNodeId === toNodeId) return null;

    const fromNode = this.nodes.get(fromNodeId);
    const toNode = this.nodes.get(toNodeId);
    if (!fromNode || !toNode) return null;

    const fromPort = fromNode.outputs.get(fromPortName);
    const toPort = toNode.inputs.get(toPortName);
    if (!fromPort || !toPort) return null;

    if (!Sanitizer.areTypesCompatible(fromPort.type, toPort.type)) {
      globalEvents.emit('toast', {
        type: 'warning',
        message: `Incompatible ports: ${fromPort.type} cannot connect to ${toPort.type}.`
      });
      return null;
    }

    // Prevent duplicate exact wire
    for (const existing of this.connections.values()) {
      if (
        existing.fromNode === fromNodeId &&
        existing.fromPort === fromPortName &&
        existing.toNode === toNodeId &&
        existing.toPort === toPortName
      ) {
        return null;
      }
    }

    // For data ports (non-trigger), a single input socket only accepts one source wire: replace existing
    if (toPort.type !== 'trigger') {
      for (const [cid, existing] of Array.from(this.connections.entries())) {
        if (existing.toNode === toNodeId && existing.toPort === toPortName) {
          this.connections.delete(cid);
          globalEvents.emit('connection:removed', cid);
        }
      }
    }

    // Warn on cycles for data cables (allow trigger loops guarded by runtime maxTicks)
    if (fromPort.type !== 'trigger' && Sanitizer.detectCycle(this.connections, fromNodeId, toNodeId)) {
      globalEvents.emit('toast', {
        type: 'warning',
        message: 'Cannot connect data wire: circular dependency detected.'
      });
      return null;
    }

    const conn = new Connection(this.generateConnId(), fromNodeId, fromPortName, toNodeId, toPortName);
    this.connections.set(conn.id, conn);

    if (!this._suppressHistory) {
      this.pushHistorySnapshot();
    }
    globalEvents.emit('connection:added', conn);
    globalEvents.emit('graph:changed', { reason: 'connection_added', connId: conn.id });
    return conn;
  }

  disconnect(connId) {
    if (!this.connections.has(connId)) return false;
    this.connections.delete(connId);
    if (!this._suppressHistory) {
      this.pushHistorySnapshot();
    }
    globalEvents.emit('connection:removed', connId);
    globalEvents.emit('graph:changed', { reason: 'connection_removed', connId });
    return true;
  }

  getInputConnection(nodeId, portName) {
    for (const conn of this.connections.values()) {
      if (conn.toNode === nodeId && conn.toPort === portName) {
        return conn;
      }
    }
    return null;
  }

  getOutputConnections(nodeId, portName) {
    const result = [];
    for (const conn of this.connections.values()) {
      if (conn.fromNode === nodeId && conn.fromPort === portName) {
        result.push(conn);
      }
    }
    return result;
  }

  getNodeConnections(nodeId) {
    const result = [];
    for (const conn of this.connections.values()) {
      if (conn.fromNode === nodeId || conn.toNode === nodeId) {
        result.push(conn);
      }
    }
    return result;
  }

  resetVariables() {
    this.variables = JSON.parse(JSON.stringify(this.initialVariables || {}));
    for (const [name, value] of Object.entries(this.variables)) {
      globalEvents.emit('variable:changed', { name, value });
    }
  }

  clear() {
    this.nodes.clear();
    this.connections.clear();
    this.variables = {};
    this.initialVariables = {};
    if (!this._suppressHistory) {
      this.pushHistorySnapshot();
    }
    globalEvents.emit('graph:cleared');
    globalEvents.emit('graph:changed', { reason: 'cleared' });
  }

  serialize() {
    const nodesArr = [];
    for (const node of this.nodes.values()) {
      nodesArr.push({
        id: node.id,
        type: node.type,
        title: node.title,
        x: Math.round(node.x),
        y: Math.round(node.y),
        width: node.width,
        collapsed: node.collapsed,
        properties: JSON.parse(JSON.stringify(node.properties))
      });
    }

    const connsArr = [];
    for (const conn of this.connections.values()) {
      connsArr.push({
        id: conn.id,
        fromNode: conn.fromNode,
        fromPort: conn.fromPort,
        toNode: conn.toNode,
        toPort: conn.toPort
      });
    }

    return {
      metadata: {
        ...this.metadata,
        updatedAt: new Date().toISOString()
      },
      variables: JSON.parse(JSON.stringify(this.variables)),
      nodes: nodesArr,
      connections: connsArr
    };
  }

  deserialize(data, registry, pushHistory = true) {
    if (!data || typeof data !== 'object') {
      throw new Error('Invalid project data.');
    }

    this._suppressHistory = true;
    try {
      this.nodes.clear();
      this.connections.clear();
      this.metadata = {
        title: data.metadata?.title || 'Untitled Project',
        description: data.metadata?.description || '',
        version: data.metadata?.version || '2.0.0',
        updatedAt: data.metadata?.updatedAt || new Date().toISOString()
      };
      this.variables = data.variables ? JSON.parse(JSON.stringify(data.variables)) : {};
      this.initialVariables = JSON.parse(JSON.stringify(this.variables));

      let maxNodeNum = 1;
      for (const nData of (data.nodes || [])) {
        const def = registry.get(nData.type);
        if (!def) {
          console.warn(`[GraphModel] Unknown node type "${nData.type}" skipped.`);
          continue;
        }
        const node = new GraphNode(nData.id, nData.type, def, nData.x ?? 100, nData.y ?? 100);
        if (nData.title) node.title = nData.title;
        if (nData.width) node.width = nData.width;
        if (nData.collapsed) node.collapsed = Boolean(nData.collapsed);
        if (nData.properties) {
          node.properties = { ...node.properties, ...JSON.parse(JSON.stringify(nData.properties)) };
        }
        this.nodes.set(node.id, node);

        const match = /^node_(\d+)$/.exec(node.id);
        if (match) maxNodeNum = Math.max(maxNodeNum, parseInt(match[1], 10) + 1);
      }
      this._nodeCounter = maxNodeNum;

      let maxConnNum = 1;
      for (const cData of (data.connections || [])) {
        if (!this.nodes.has(cData.fromNode) || !this.nodes.has(cData.toNode)) continue;
        const conn = new Connection(
          cData.id || this.generateConnId(),
          cData.fromNode,
          cData.fromPort,
          cData.toNode,
          cData.toPort
        );
        this.connections.set(conn.id, conn);
        const match = /^conn_(\d+)$/.exec(conn.id);
        if (match) maxConnNum = Math.max(maxConnNum, parseInt(match[1], 10) + 1);
      }
      this._connCounter = maxConnNum;
    } finally {
      this._suppressHistory = false;
    }

    if (pushHistory) {
      this.history = [];
      this.historyIndex = -1;
      this.pushHistorySnapshot();
    }

    globalEvents.emit('graph:deserialized', data);
    globalEvents.emit('graph:changed', { reason: 'deserialized' });
  }

  pushHistorySnapshot() {
    if (this._suppressHistory) return;
    const snap = JSON.stringify(this.serialize());
    if (this.historyIndex >= 0 && this.history[this.historyIndex] === snap) {
      return;
    }
    this.history = this.history.slice(0, this.historyIndex + 1);
    this.history.push(snap);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    this.historyIndex = this.history.length - 1;
    globalEvents.emit('history:changed', {
      canUndo: this.canUndo(),
      canRedo: this.canRedo()
    });
  }

  canUndo() {
    return this.historyIndex > 0;
  }

  canRedo() {
    return this.historyIndex >= 0 && this.historyIndex < this.history.length - 1;
  }

  undo(registry) {
    if (!this.canUndo()) return false;
    this.historyIndex--;
    const data = JSON.parse(this.history[this.historyIndex]);
    this.deserialize(data, registry, false);
    globalEvents.emit('history:changed', { canUndo: this.canUndo(), canRedo: this.canRedo() });
    return true;
  }

  redo(registry) {
    if (!this.canRedo()) return false;
    this.historyIndex++;
    const data = JSON.parse(this.history[this.historyIndex]);
    this.deserialize(data, registry, false);
    globalEvents.emit('history:changed', { canUndo: this.canUndo(), canRedo: this.canRedo() });
    return true;
  }

  /**
   * Auto-arrange nodes cleanly in topological columns (left-to-right)
   */
  autoLayout() {
    const nodes = Array.from(this.nodes.values());
    if (nodes.length === 0) return;

    const inDegree = new Map();
    const outEdges = new Map();
    for (const n of nodes) {
      inDegree.set(n.id, 0);
      outEdges.set(n.id, []);
    }
    for (const c of this.connections.values()) {
      if (outEdges.has(c.fromNode) && inDegree.has(c.toNode)) {
        outEdges.get(c.fromNode).push(c.toNode);
        inDegree.set(c.toNode, inDegree.get(c.toNode) + 1);
      }
    }

    const levels = new Map();
    const queue = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) {
        levels.set(id, 0);
        queue.push(id);
      }
    }

    // Handle cycles or disconnected components
    while (queue.length > 0) {
      const curr = queue.shift();
      const lvl = levels.get(curr) || 0;
      for (const next of outEdges.get(curr) || []) {
        const nextLvl = Math.max(levels.get(next) || 0, lvl + 1);
        levels.set(next, nextLvl);
        inDegree.set(next, inDegree.get(next) - 1);
        if (inDegree.get(next) === 0) {
          queue.push(next);
        }
      }
    }

    for (const n of nodes) {
      if (!levels.has(n.id)) levels.set(n.id, 0);
    }

    const columns = new Map();
    for (const n of nodes) {
      const col = levels.get(n.id);
      if (!columns.has(col)) columns.set(col, []);
      columns.get(col).push(n);
    }

    const colSpacing = 340;
    const rowSpacing = 220;
    for (const [col, colNodes] of Array.from(columns.entries()).sort((a, b) => a[0] - b[0])) {
      colNodes.forEach((n, idx) => {
        n.x = 60 + col * colSpacing;
        n.y = 60 + idx * rowSpacing;
      });
    }

    this.pushHistorySnapshot();
    globalEvents.emit('graph:deserialized', this.serialize());
    globalEvents.emit('graph:changed', { reason: 'auto_layout' });
  }
}
