/**
 * CosyUI v2 - High-Performance 60fps Graph View Canvas Engine
 * Container-relative coordinates, rAF-batched transforms, incremental SVG cable updates,
 * marquee selection, magnetic port snapping, and context menus.
 */
import { MathUtils } from '../utils/math.js';
import { Sanitizer } from '../utils/sanitizer.js';
import { globalEvents } from '../utils/event-bus.js';

export class GraphView {
  constructor(container, world, svgLayer, nodesLayer, minimapCanvas, minimapViewport, model, registry) {
    this.container = container;
    this.world = world;
    this.svgLayer = svgLayer;
    this.connectionsGroup = svgLayer.querySelector('#svgConnectionsGroup');
    this.draftCable = svgLayer.querySelector('#svgDraftCable');
    this.nodesLayer = nodesLayer;
    this.minimapCanvas = minimapCanvas;
    this.minimapViewport = minimapViewport;
    this.minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.model = model;
    this.registry = registry;

    // Viewport state
    this.panX = 60;
    this.panY = 60;
    this.zoom = 1.0;
    this.minZoom = 0.25;
    this.maxZoom = 2.25;

    // Selection state
    this.selectedNodeIds = new Set();
    this.selectedConnectionId = null;

    // Interaction state
    this.isPanning = false;
    this.panStartMouse = { x: 0, y: 0 };
    this.panStartOffset = { x: 0, y: 0 };

    this.isDraggingNodes = false;
    this.dragStartMouse = { x: 0, y: 0 };
    this.nodeInitialPositions = new Map();
    this._dragMoved = false;

    this.isMarqueeSelecting = false;
    this.marqueeStart = { x: 0, y: 0 };
    this.marqueeEl = null;

    this.isDraggingWire = false;
    this.wireSourcePort = null;
    this.wireSourceNode = null;
    this.wireSourcePos = { x: 0, y: 0 };
    this.snappedTargetPort = null;

    // DOM caches
    this.nodeElements = new Map();
    this.connectionPaths = new Map(); // connId -> { hitPath, visPath }

    // rAF scheduling flags
    this._rafTransform = false;
    this._rafMinimap = false;
    this._dirtyCableNodes = new Set();
    this._rafCables = false;

    this.createMarqueeElement();
    this.initEvents();
    this.initModelListeners();

    this.updateTransformImmediate();
    this.render();
  }

  createMarqueeElement() {
    this.marqueeEl = document.createElement('div');
    this.marqueeEl.className = 'graph-marquee-box';
    this.marqueeEl.style.display = 'none';
    this.container.appendChild(this.marqueeEl);
  }

  getLocalCoords(clientX, clientY) {
    const rect = this.container.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  }

  clientToWorld(clientX, clientY) {
    const local = this.getLocalCoords(clientX, clientY);
    return MathUtils.screenToWorld(local.x, local.y, this.panX, this.panY, this.zoom);
  }

  initModelListeners() {
    globalEvents.on('node:added', (node) => {
      this.createNodeElement(node);
      this.scheduleMinimapUpdate();
    });
    globalEvents.on('node:updated', (node) => {
      this.refreshNodeElement(node);
    });
    globalEvents.on('node:removed', (nodeId) => this.removeNodeElement(nodeId));
    globalEvents.on('connection:added', (conn) => this.addConnectionPath(conn));
    globalEvents.on('connection:removed', (connId) => this.removeConnectionPath(connId));
    globalEvents.on('graph:cleared', () => {
      this.selectedNodeIds.clear();
      this.selectedConnectionId = null;
      this.render();
    });
    globalEvents.on('graph:deserialized', () => {
      this.selectedNodeIds.clear();
      this.selectedConnectionId = null;
      this.render();
    });
    globalEvents.on('runtime:node_pulse', ({ nodeId }) => this.pulseNode(nodeId));
    globalEvents.on('runtime:node_error', ({ nodeId }) => this.markNodeError(nodeId));
    globalEvents.on('runtime:cable_pulse', ({ connId }) => this.pulseCable(connId));
  }

  initEvents() {
    // Canvas pointerdown: Pan or Shift+Marquee select
    this.container.addEventListener('pointerdown', (e) => {
      const isCanvasBg =
        e.target === this.container ||
        e.target === this.world ||
        e.target === this.svgLayer ||
        e.target === this.connectionsGroup;

      if (!isCanvasBg) return;
      if (e.button === 2) return; // Context menu handled separately

      if (e.shiftKey && e.button === 0) {
        this.isMarqueeSelecting = true;
        this.marqueeStart = this.getLocalCoords(e.clientX, e.clientY);
        this.marqueeEl.style.display = 'block';
        this.marqueeEl.style.left = `${this.marqueeStart.x}px`;
        this.marqueeEl.style.top = `${this.marqueeStart.y}px`;
        this.marqueeEl.style.width = '0px';
        this.marqueeEl.style.height = '0px';
        this.container.setPointerCapture(e.pointerId);
        return;
      }

      if (e.button === 0 || e.button === 1) {
        this.isPanning = true;
        this.panStartMouse = { x: e.clientX, y: e.clientY };
        this.panStartOffset = { x: this.panX, y: this.panY };
        this.container.classList.add('is-panning');
        this.container.setPointerCapture(e.pointerId);
        this.clearSelection();
      }
    });

    // Global pointermove for smooth drag even outside container
    window.addEventListener('pointermove', (e) => {
      if (this.isPanning) {
        this.panX = this.panStartOffset.x + (e.clientX - this.panStartMouse.x);
        this.panY = this.panStartOffset.y + (e.clientY - this.panStartMouse.y);
        this.scheduleTransformUpdate();
        this.scheduleMinimapUpdate();
        return;
      }

      if (this.isMarqueeSelecting) {
        const curr = this.getLocalCoords(e.clientX, e.clientY);
        const x = Math.min(this.marqueeStart.x, curr.x);
        const y = Math.min(this.marqueeStart.y, curr.y);
        const w = Math.abs(curr.x - this.marqueeStart.x);
        const h = Math.abs(curr.y - this.marqueeStart.y);
        this.marqueeEl.style.left = `${x}px`;
        this.marqueeEl.style.top = `${y}px`;
        this.marqueeEl.style.width = `${w}px`;
        this.marqueeEl.style.height = `${h}px`;
        this.selectNodesInScreenRect(x, y, w, h);
        return;
      }

      if (this.isDraggingNodes) {
        const dx = (e.clientX - this.dragStartMouse.x) / this.zoom;
        const dy = (e.clientY - this.dragStartMouse.y) / this.zoom;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) this._dragMoved = true;

        for (const [nodeId, initialPos] of this.nodeInitialPositions.entries()) {
          const node = this.model.nodes.get(nodeId);
          if (node) {
            node.x = MathUtils.snapToGrid(initialPos.x + dx, 16);
            node.y = MathUtils.snapToGrid(initialPos.y + dy, 16);
            this.updateNodePosition(node);
            this._dirtyCableNodes.add(nodeId);
          }
        }
        this.scheduleIncrementalCableUpdate();
        this.scheduleMinimapUpdate();
        return;
      }

      if (this.isDraggingWire) {
        const worldPos = this.clientToWorld(e.clientX, e.clientY);
        this.checkMagneticPortSnap(e.clientX, e.clientY);
        if (this.snappedTargetPort && this.snappedTargetPort.compatible) {
          const snappedPos = this.getHandleWorldPosition(this.snappedTargetPort.handle);
          this.updateDraftWire(snappedPos.x, snappedPos.y);
        } else {
          this.updateDraftWire(worldPos.x, worldPos.y);
        }
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (this.isPanning) {
        this.isPanning = false;
        this.container.classList.remove('is-panning');
        try { this.container.releasePointerCapture(e.pointerId); } catch {}
      }

      if (this.isMarqueeSelecting) {
        this.isMarqueeSelecting = false;
        this.marqueeEl.style.display = 'none';
        try { this.container.releasePointerCapture(e.pointerId); } catch {}
      }

      if (this.isDraggingNodes) {
        this.isDraggingNodes = false;
        if (this._dragMoved) {
          this.model.pushHistorySnapshot();
          globalEvents.emit('graph:changed', { reason: 'node_moved' });
        }
        this._dragMoved = false;
      }

      if (this.isDraggingWire) {
        this.endWireDrag();
      }
    });

    // Smooth cursor-centered wheel zoom
    this.container.addEventListener('wheel', (e) => {
      // Allow scrolling inside textareas inside nodes
      if (e.target.tagName === 'TEXTAREA' && e.target.scrollHeight > e.target.clientHeight) {
        return;
      }
      e.preventDefault();
      const local = this.getLocalCoords(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.09 : 0.917;
      const newZoom = MathUtils.clamp(this.zoom * factor, this.minZoom, this.maxZoom);

      this.panX = local.x - (local.x - this.panX) * (newZoom / this.zoom);
      this.panY = local.y - (local.y - this.panY) * (newZoom / this.zoom);
      this.zoom = newZoom;

      this.scheduleTransformUpdate();
      this.scheduleMinimapUpdate();
    }, { passive: false });

    // Right-click context menu on canvas or node
    this.container.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const nodeEl = e.target.closest('.cosy-node');
      const nodeId = nodeEl ? nodeEl.dataset.nodeId : null;
      const worldPos = this.clientToWorld(e.clientX, e.clientY);
      globalEvents.emit('canvas:contextmenu', {
        clientX: e.clientX,
        clientY: e.clientY,
        worldPos,
        nodeId
      });
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.selectedNodeIds.size > 0) {
          e.preventDefault();
          for (const id of Array.from(this.selectedNodeIds)) {
            this.model.removeNode(id);
          }
          this.selectedNodeIds.clear();
        } else if (this.selectedConnectionId) {
          e.preventDefault();
          this.model.disconnect(this.selectedConnectionId);
          this.selectedConnectionId = null;
        }
      } else if ((e.key === 'd' || e.key === 'D') && (e.ctrlKey || e.metaKey)) {
        if (this.selectedNodeIds.size > 0) {
          e.preventDefault();
          const newIds = [];
          for (const id of Array.from(this.selectedNodeIds)) {
            const dup = this.model.duplicateNode(id, this.registry);
            if (dup) newIds.push(dup.id);
          }
          this.selectedNodeIds = new Set(newIds);
          this.updateSelectionUI();
        }
      } else if (e.key === 'f' || e.key === 'F') {
        this.fitToView();
      } else if (e.key === '0' && !e.ctrlKey && !e.metaKey) {
        this.resetView();
      }
    });

    // Minimap pan
    if (this.minimapCanvas) {
      this.minimapCanvas.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.panToMinimapCoord(e);
        const onMove = (ev) => this.panToMinimapCoord(ev);
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }
  }

  selectNodesInScreenRect(sx, sy, sw, sh) {
    const p1 = MathUtils.screenToWorld(sx, sy, this.panX, this.panY, this.zoom);
    const p2 = MathUtils.screenToWorld(sx + sw, sy + sh, this.panX, this.panY, this.zoom);
    const worldRect = {
      x: Math.min(p1.x, p2.x),
      y: Math.min(p1.y, p2.y),
      w: Math.abs(p2.x - p1.x),
      h: Math.abs(p2.y - p1.y)
    };

    this.selectedNodeIds.clear();
    for (const node of this.model.nodes.values()) {
      const el = this.nodeElements.get(node.id);
      const nw = el ? el.offsetWidth : node.width;
      const nh = el ? el.offsetHeight : (node.height || 140);
      if (MathUtils.rectsIntersect(worldRect, { x: node.x, y: node.y, w: nw, h: nh })) {
        this.selectedNodeIds.add(node.id);
      }
    }
    this.updateSelectionUI();
  }

  scheduleTransformUpdate() {
    if (this._rafTransform) return;
    this._rafTransform = true;
    requestAnimationFrame(() => {
      this._rafTransform = false;
      this.updateTransformImmediate();
    });
  }

  updateTransform() {
    this.updateTransformImmediate();
  }

  updateTransformImmediate() {
    this.world.style.transform = `translate3d(${this.panX.toFixed(1)}px, ${this.panY.toFixed(1)}px, 0) scale(${this.zoom.toFixed(4)})`;

    // Sync background dot grid smoothly to pan/zoom
    const gridSize = 24 * this.zoom;
    this.container.style.backgroundSize = `${gridSize.toFixed(2)}px ${gridSize.toFixed(2)}px`;
    this.container.style.backgroundPosition = `${(this.panX % gridSize).toFixed(1)}px ${(this.panY % gridSize).toFixed(1)}px`;

    globalEvents.emit('graph:viewport_changed', {
      panX: this.panX,
      panY: this.panY,
      zoom: this.zoom
    });
  }

  scheduleMinimapUpdate() {
    if (this._rafMinimap) return;
    this._rafMinimap = true;
    requestAnimationFrame(() => {
      this._rafMinimap = false;
      this.updateMinimap();
    });
  }

  scheduleIncrementalCableUpdate() {
    if (this._rafCables) return;
    this._rafCables = true;
    requestAnimationFrame(() => {
      this._rafCables = false;
      const dirty = Array.from(this._dirtyCableNodes);
      this._dirtyCableNodes.clear();
      this.updateConnectionsForNodes(dirty);
    });
  }

  render() {
    this.nodesLayer.innerHTML = '';
    this.nodeElements.clear();
    for (const node of this.model.nodes.values()) {
      this.createNodeElement(node);
    }
    // Wait one frame for layout measurements so port rects are accurate
    requestAnimationFrame(() => {
      this.renderConnections();
      this.updateMinimap();
    });
  }

  refreshNodeElement(node) {
    const oldEl = this.nodeElements.get(node.id);
    if (oldEl) oldEl.remove();
    this.createNodeElement(node);
    this.updateSelectionUI();
    requestAnimationFrame(() => this.updateConnectionsForNodes([node.id]));
  }

  createNodeElement(node) {
    const el = document.createElement('div');
    const category = node.definition.category || 'utils';
    el.className = `cosy-node cat-${category}`;
    el.id = `dom_${node.id}`;
    el.dataset.nodeId = node.id;
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.width = `${node.width}px`;

    if (node.collapsed) el.classList.add('collapsed');

    // Header
    const header = document.createElement('div');
    header.className = 'node-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'node-title-group';

    const icon = document.createElement('span');
    icon.className = 'node-category-icon';
    icon.textContent = node.definition.icon || '◆';

    const titleText = document.createElement('span');
    titleText.className = 'node-title-text';
    titleText.textContent = node.title;
    titleText.title = `${node.title} (${node.type})`;

    titleGroup.appendChild(icon);
    titleGroup.appendChild(titleText);

    const actions = document.createElement('div');
    actions.className = 'node-actions';

    // Quick run-from-node button for triggerable nodes
    if (node.definition.execute) {
      const runBtn = document.createElement('button');
      runBtn.className = 'node-btn node-btn-run';
      runBtn.textContent = '▶';
      runBtn.title = 'Run from this node';
      runBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        globalEvents.emit('runtime:run_node', { nodeId: node.id });
      });
      actions.appendChild(runBtn);
    }

    const collapseBtn = document.createElement('button');
    collapseBtn.className = 'node-btn';
    collapseBtn.textContent = node.collapsed ? '▸' : '▾';
    collapseBtn.title = 'Collapse / Expand';
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      node.collapsed = !node.collapsed;
      el.classList.toggle('collapsed', node.collapsed);
      collapseBtn.textContent = node.collapsed ? '▸' : '▾';
      requestAnimationFrame(() => this.updateConnectionsForNodes([node.id]));
    });

    const closeBtn = document.createElement('button');
    closeBtn.className = 'node-btn node-btn-delete';
    closeBtn.textContent = '×';
    closeBtn.title = 'Delete Node';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.model.removeNode(node.id);
    });

    actions.appendChild(collapseBtn);
    actions.appendChild(closeBtn);
    header.appendChild(titleGroup);
    header.appendChild(actions);

    // Drag from header
    header.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.button !== 0) return;
      e.stopPropagation();

      if (!this.selectedNodeIds.has(node.id)) {
        if (!e.shiftKey) this.selectedNodeIds.clear();
        this.selectedNodeIds.add(node.id);
        this.selectedConnectionId = null;
        this.updateSelectionUI();
      }

      this.isDraggingNodes = true;
      this._dragMoved = false;
      this.dragStartMouse = { x: e.clientX, y: e.clientY };
      this.nodeInitialPositions.clear();
      for (const selId of this.selectedNodeIds) {
        const selNode = this.model.nodes.get(selId);
        if (selNode) {
          this.nodeInitialPositions.set(selId, { x: selNode.x, y: selNode.y });
        }
      }
    });

    // Body
    const body = document.createElement('div');
    body.className = 'node-body';

    // Sockets
    const hasInputs = node.inputs.size > 0;
    const hasOutputs = node.outputs.size > 0;
    if (hasInputs || hasOutputs) {
      const sockets = document.createElement('div');
      sockets.className = 'node-sockets';

      const inputsCol = document.createElement('div');
      inputsCol.className = 'node-inputs';
      for (const port of node.inputs.values()) {
        inputsCol.appendChild(this.createPortElement(port, node));
      }

      const outputsCol = document.createElement('div');
      outputsCol.className = 'node-outputs';
      for (const port of node.outputs.values()) {
        outputsCol.appendChild(this.createPortElement(port, node));
      }

      sockets.appendChild(inputsCol);
      sockets.appendChild(outputsCol);
      body.appendChild(sockets);
    }

    // Inline Properties
    if (node.definition.properties && Object.keys(node.definition.properties).length > 0) {
      const controls = document.createElement('div');
      controls.className = 'node-controls';
      for (const [propName, propDef] of Object.entries(node.definition.properties)) {
        controls.appendChild(this.createPropertyControl(propName, propDef, node));
      }
      body.appendChild(controls);
    }

    el.appendChild(header);
    el.appendChild(body);

    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.port-handle') || e.target.closest('button')) return;
      if (!e.shiftKey && !this.selectedNodeIds.has(node.id)) {
        this.selectedNodeIds.clear();
      }
      this.selectedNodeIds.add(node.id);
      this.selectedConnectionId = null;
      this.updateSelectionUI();
    });

    this.nodesLayer.appendChild(el);
    this.nodeElements.set(node.id, el);
    return el;
  }

  createPortElement(port, node) {
    const portEl = document.createElement('div');
    portEl.className = `cosy-port port-${port.type}`;
    portEl.dataset.nodeId = node.id;
    portEl.dataset.portName = port.name;
    portEl.dataset.direction = port.direction;
    portEl.dataset.portType = port.type;

    const handle = document.createElement('div');
    handle.className = 'port-handle';
    handle.title = `${port.label} (${port.type})`;

    const label = document.createElement('span');
    label.className = 'port-label';
    label.textContent = port.label;

    portEl.appendChild(handle);
    portEl.appendChild(label);

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.startWireDrag(port, node, handle);
    });

    return portEl;
  }

  createPropertyControl(propName, propDef, node) {
    const field = document.createElement('div');
    field.className = 'node-control-field';

    if (propDef.type === 'checkbox') {
      const label = document.createElement('label');
      label.className = 'node-checkbox-label';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(node.properties[propName]);
      input.addEventListener('change', () => {
        node.properties[propName] = input.checked;
        this.model.pushHistorySnapshot();
        globalEvents.emit('node:property_changed', { nodeId: node.id, propName, value: input.checked });
        globalEvents.emit('graph:changed', { reason: 'property_changed', nodeId: node.id });
      });
      const span = document.createElement('span');
      span.textContent = propDef.label || propName;
      label.appendChild(input);
      label.appendChild(span);
      field.appendChild(label);
      return field;
    }

    const label = document.createElement('label');
    label.className = 'node-control-label';
    label.textContent = propDef.label || propName;
    field.appendChild(label);

    const val = node.properties[propName] !== undefined ? node.properties[propName] : (propDef.default ?? '');

    if (propDef.type === 'select') {
      const select = document.createElement('select');
      select.className = 'node-select';
      for (const opt of (propDef.options || [])) {
        const option = document.createElement('option');
        option.value = typeof opt === 'object' ? opt.value : opt;
        option.textContent = typeof opt === 'object' ? opt.label : opt;
        if (String(option.value) === String(val)) option.selected = true;
        select.appendChild(option);
      }
      select.addEventListener('change', () => {
        node.properties[propName] = select.value;
        this.model.pushHistorySnapshot();
        globalEvents.emit('node:property_changed', { nodeId: node.id, propName, value: select.value });
        globalEvents.emit('graph:changed', { reason: 'property_changed', nodeId: node.id });
      });
      field.appendChild(select);
    } else if (propDef.type === 'textarea') {
      const textarea = document.createElement('textarea');
      textarea.className = 'node-textarea';
      textarea.value = Array.isArray(val) ? val.join('\n') : String(val);
      textarea.placeholder = propDef.placeholder || '';
      textarea.rows = propDef.rows || 2;
      textarea.addEventListener('input', () => {
        node.properties[propName] = propDef.isList
          ? textarea.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
          : textarea.value;
        globalEvents.emit('node:property_changed', { nodeId: node.id, propName, value: node.properties[propName] });
      });
      textarea.addEventListener('change', () => {
        this.model.pushHistorySnapshot();
        globalEvents.emit('graph:changed', { reason: 'property_changed', nodeId: node.id });
      });
      field.appendChild(textarea);
    } else if (propDef.type === 'color') {
      const row = document.createElement('div');
      row.className = 'node-color-row';
      const colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.className = 'node-color-input';
      colorInput.value = val || '#f59e0b';
      const hexLabel = document.createElement('span');
      hexLabel.className = 'node-color-hex';
      hexLabel.textContent = colorInput.value;
      colorInput.addEventListener('input', () => {
        node.properties[propName] = colorInput.value;
        hexLabel.textContent = colorInput.value;
        globalEvents.emit('node:property_changed', { nodeId: node.id, propName, value: colorInput.value });
      });
      colorInput.addEventListener('change', () => {
        this.model.pushHistorySnapshot();
        globalEvents.emit('graph:changed', { reason: 'property_changed', nodeId: node.id });
      });
      row.appendChild(colorInput);
      row.appendChild(hexLabel);
      field.appendChild(row);
    } else {
      const input = document.createElement('input');
      input.className = 'node-input';
      input.type = propDef.type === 'number' ? 'number' : 'text';
      if (propDef.step !== undefined) input.step = propDef.step;
      if (propDef.min !== undefined) input.min = propDef.min;
      if (propDef.max !== undefined) input.max = propDef.max;
      input.value = Array.isArray(val) ? val.join(', ') : String(val);
      input.placeholder = propDef.placeholder || '';
      input.addEventListener('input', () => {
        node.properties[propName] = propDef.type === 'number'
          ? Number(input.value)
          : (propDef.isList ? input.value.split(',').map(s => s.trim()).filter(Boolean) : input.value);
        globalEvents.emit('node:property_changed', { nodeId: node.id, propName, value: node.properties[propName] });
      });
      input.addEventListener('change', () => {
        this.model.pushHistorySnapshot();
        globalEvents.emit('graph:changed', { reason: 'property_changed', nodeId: node.id });
      });
      field.appendChild(input);
    }

    return field;
  }

  updateNodePosition(node) {
    const el = this.nodeElements.get(node.id);
    if (el) {
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
    }
  }

  removeNodeElement(nodeId) {
    const el = this.nodeElements.get(nodeId);
    if (el) {
      el.remove();
      this.nodeElements.delete(nodeId);
    }
    this.selectedNodeIds.delete(nodeId);
    this.scheduleMinimapUpdate();
  }

  clearSelection() {
    this.selectedNodeIds.clear();
    this.selectedConnectionId = null;
    this.updateSelectionUI();
  }

  updateSelectionUI() {
    for (const [nodeId, el] of this.nodeElements.entries()) {
      el.classList.toggle('selected', this.selectedNodeIds.has(nodeId));
    }
    for (const [connId, entry] of this.connectionPaths.entries()) {
      entry.visPath.classList.toggle('cable-active', this.selectedConnectionId === connId);
    }
  }

  // --- Wire Dragging & Magnetic Snapping ---

  getHandleWorldPosition(handle) {
    const rect = handle.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return this.clientToWorld(cx, cy);
  }

  startWireDrag(port, node, handle) {
    this.isDraggingWire = true;
    this.wireSourcePort = port;
    this.wireSourceNode = node;
    this.wireSourcePos = this.getHandleWorldPosition(handle);
    this.draftCable.setAttribute('class', `graph-draft-cable cable-${port.type}`);
    this.draftCable.style.display = 'block';
    this.updateDraftWire(this.wireSourcePos.x, this.wireSourcePos.y);
  }

  updateDraftWire(targetWorldX, targetWorldY) {
    const p1 = this.wireSourcePos;
    const p2 = { x: targetWorldX, y: targetWorldY };
    const isOut = this.wireSourcePort.direction === 'output';
    const x1 = isOut ? p1.x : p2.x;
    const y1 = isOut ? p1.y : p2.y;
    const x2 = isOut ? p2.x : p1.x;
    const y2 = isOut ? p2.y : p1.y;

    const bezier = MathUtils.calculateCubicBezier(x1, y1, x2, y2);
    this.draftCable.setAttribute('d', bezier.path);
  }

  checkMagneticPortSnap(clientX, clientY) {
    const snapRadius = 26;
    const portHandles = this.nodesLayer.querySelectorAll('.port-handle');
    let best = null;
    let bestDist = snapRadius;

    for (const handle of portHandles) {
      const rect = handle.getBoundingClientRect();
      const hx = rect.left + rect.width / 2;
      const hy = rect.top + rect.height / 2;
      const d = MathUtils.distance(clientX, clientY, hx, hy);
      if (d <= bestDist) {
        const portEl = handle.closest('.cosy-port');
        const targetNodeId = portEl.dataset.nodeId;
        const targetPortName = portEl.dataset.portName;
        const targetDir = portEl.dataset.direction;
        if (targetNodeId === this.wireSourceNode.id || targetDir === this.wireSourcePort.direction) {
          continue;
        }
        const targetPort = this.model.getPort(targetNodeId, targetPortName, targetDir);
        if (!targetPort) continue;

        const srcIsOut = this.wireSourcePort.direction === 'output';
        const fromType = srcIsOut ? this.wireSourcePort.type : targetPort.type;
        const toType = srcIsOut ? targetPort.type : this.wireSourcePort.type;
        const compatible = Sanitizer.areTypesCompatible(fromType, toType);

        bestDist = d;
        best = { handle, port: targetPort, nodeId: targetNodeId, compatible };
      }
    }

    if (this.snappedTargetPort && this.snappedTargetPort.handle !== best?.handle) {
      this.snappedTargetPort.handle.classList.remove('snapped', 'snapped-invalid');
    }

    if (best) {
      best.handle.classList.toggle('snapped', best.compatible);
      best.handle.classList.toggle('snapped-invalid', !best.compatible);
      this.snappedTargetPort = best;
    } else {
      this.snappedTargetPort = null;
    }
  }

  endWireDrag() {
    this.isDraggingWire = false;
    this.draftCable.style.display = 'none';

    if (this.snappedTargetPort) {
      this.snappedTargetPort.handle.classList.remove('snapped', 'snapped-invalid');
      if (this.snappedTargetPort.compatible) {
        const srcIsOut = this.wireSourcePort.direction === 'output';
        const fromNodeId = srcIsOut ? this.wireSourceNode.id : this.snappedTargetPort.nodeId;
        const fromPortName = srcIsOut ? this.wireSourcePort.name : this.snappedTargetPort.port.name;
        const toNodeId = srcIsOut ? this.snappedTargetPort.nodeId : this.wireSourceNode.id;
        const toPortName = srcIsOut ? this.snappedTargetPort.port.name : this.wireSourcePort.name;
        this.model.connect(fromNodeId, fromPortName, toNodeId, toPortName);
      }
    }

    this.wireSourcePort = null;
    this.wireSourceNode = null;
    this.snappedTargetPort = null;
  }

  // --- Incremental SVG Cables Rendering ---

  renderConnections() {
    this.connectionsGroup.innerHTML = '';
    this.connectionPaths.clear();
    for (const conn of this.model.connections.values()) {
      this.addConnectionPath(conn);
    }
  }

  addConnectionPath(conn) {
    if (this.connectionPaths.has(conn.id)) {
      this.updateConnectionPath(conn);
      return;
    }

    const fromPos = this.getPortWorldPosition(conn.fromNode, conn.fromPort, 'output');
    const toPos = this.getPortWorldPosition(conn.toNode, conn.toPort, 'input');
    if (!fromPos || !toPos) return;

    const bezier = MathUtils.calculateCubicBezier(fromPos.x, fromPos.y, toPos.x, toPos.y);
    const fromPort = this.model.getPort(conn.fromNode, conn.fromPort, 'output');
    const portType = fromPort?.type || 'any';

    // Wide invisible hit path for effortless clicking
    const hitPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hitPath.setAttribute('d', bezier.path);
    hitPath.setAttribute('class', 'graph-cable-hit');
    hitPath.dataset.connectionId = conn.id;

    const visPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    visPath.setAttribute('d', bezier.path);
    visPath.setAttribute('class', `graph-cable-path cable-${portType}`);
    visPath.dataset.connectionId = conn.id;

    const onSelect = (e) => {
      e.stopPropagation();
      this.selectedConnectionId = conn.id;
      this.selectedNodeIds.clear();
      this.updateSelectionUI();
    };
    const onDblClick = (e) => {
      e.stopPropagation();
      this.model.disconnect(conn.id);
    };

    hitPath.addEventListener('click', onSelect);
    hitPath.addEventListener('dblclick', onDblClick);
    visPath.addEventListener('click', onSelect);
    visPath.addEventListener('dblclick', onDblClick);

    this.connectionsGroup.appendChild(hitPath);
    this.connectionsGroup.appendChild(visPath);
    this.connectionPaths.set(conn.id, { hitPath, visPath });
  }

  updateConnectionPath(conn) {
    const entry = this.connectionPaths.get(conn.id);
    if (!entry) return;
    const fromPos = this.getPortWorldPosition(conn.fromNode, conn.fromPort, 'output');
    const toPos = this.getPortWorldPosition(conn.toNode, conn.toPort, 'input');
    if (!fromPos || !toPos) return;
    const bezier = MathUtils.calculateCubicBezier(fromPos.x, fromPos.y, toPos.x, toPos.y);
    entry.hitPath.setAttribute('d', bezier.path);
    entry.visPath.setAttribute('d', bezier.path);
  }

  updateConnectionsForNodes(nodeIds) {
    const set = new Set(nodeIds);
    for (const conn of this.model.connections.values()) {
      if (set.has(conn.fromNode) || set.has(conn.toNode)) {
        this.updateConnectionPath(conn);
      }
    }
  }

  removeConnectionPath(connId) {
    const entry = this.connectionPaths.get(connId);
    if (entry) {
      entry.hitPath.remove();
      entry.visPath.remove();
      this.connectionPaths.delete(connId);
    }
    if (this.selectedConnectionId === connId) {
      this.selectedConnectionId = null;
    }
  }

  getPortWorldPosition(nodeId, portName, direction) {
    const el = this.nodeElements.get(nodeId);
    if (!el) return null;

    // If node is collapsed, anchor cables cleanly to left/right edge of header
    if (el.classList.contains('collapsed')) {
      const rect = el.getBoundingClientRect();
      const cx = direction === 'output' ? rect.right : rect.left;
      const cy = rect.top + rect.height / 2;
      return this.clientToWorld(cx, cy);
    }

    const selector = direction
      ? `.cosy-port[data-port-name="${portName}"][data-direction="${direction}"]`
      : `.cosy-port[data-port-name="${portName}"]`;
    const portEl = el.querySelector(selector);
    if (!portEl) return null;

    const handle = portEl.querySelector('.port-handle');
    if (!handle) return null;
    return this.getHandleWorldPosition(handle);
  }

  // --- Execution Pulses ---

  pulseNode(nodeId) {
    const el = this.nodeElements.get(nodeId);
    if (!el) return;
    el.classList.remove('node-executing', 'node-error');
    void el.offsetWidth;
    el.classList.add('node-executing');
  }

  markNodeError(nodeId) {
    const el = this.nodeElements.get(nodeId);
    if (!el) return;
    el.classList.remove('node-executing');
    el.classList.add('node-error');
    setTimeout(() => el.classList.remove('node-error'), 2400);
  }

  pulseCable(connId) {
    const entry = this.connectionPaths.get(connId);
    if (!entry) return;
    const pulse = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    pulse.setAttribute('d', entry.visPath.getAttribute('d'));
    pulse.setAttribute('class', 'graph-cable-pulse');
    this.connectionsGroup.appendChild(pulse);
    setTimeout(() => pulse.remove(), 750);
  }

  // --- Minimap & Camera Navigation ---

  panToMinimapCoord(e) {
    const rect = this.minimapCanvas.getBoundingClientRect();
    const mx = (e.clientX - rect.left) / rect.width;
    const my = (e.clientY - rect.top) / rect.height;
    const aabb = MathUtils.calculateAABB(Array.from(this.model.nodes.values()), 240);

    const worldTargetX = aabb.minX + mx * aabb.width;
    const worldTargetY = aabb.minY + my * aabb.height;

    this.panX = this.container.clientWidth / 2 - worldTargetX * this.zoom;
    this.panY = this.container.clientHeight / 2 - worldTargetY * this.zoom;

    this.scheduleTransformUpdate();
    this.scheduleMinimapUpdate();
  }

  updateMinimap() {
    if (!this.minimapCanvas || !this.minimapCtx) return;
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width = 160;
    const h = this.minimapCanvas.height = 104;
    ctx.clearRect(0, 0, w, h);

    const nodes = Array.from(this.model.nodes.values());
    if (nodes.length === 0) return;

    const aabb = MathUtils.calculateAABB(nodes, 240);
    const mapX = (x) => ((x - aabb.minX) / aabb.width) * w;
    const mapY = (y) => ((y - aabb.minY) / aabb.height) * h;

    const catColors = {
      flow: '#f59e0b',
      llm: '#8b5cf6',
      ui: '#a855f7',
      game: '#10b981',
      utils: '#64748b'
    };

    for (const node of nodes) {
      const cat = node.definition?.category || 'utils';
      ctx.fillStyle = this.selectedNodeIds.has(node.id) ? '#ffffff' : (catColors[cat] || '#64748b');
      const nx = mapX(node.x);
      const ny = mapY(node.y);
      const nw = Math.max(5, (node.width / aabb.width) * w);
      const nh = Math.max(4, ((node.height || 140) / aabb.height) * h);
      ctx.fillRect(nx, ny, nw, nh);
    }

    const vpW = this.container.clientWidth || 800;
    const vpH = this.container.clientHeight || 600;
    const vpLeft = -this.panX / this.zoom;
    const vpTop = -this.panY / this.zoom;
    const vpRight = (vpW - this.panX) / this.zoom;
    const vpBottom = (vpH - this.panY) / this.zoom;

    const vx = mapX(vpLeft);
    const vy = mapY(vpTop);
    const vw = mapX(vpRight) - vx;
    const vh = mapY(vpBottom) - vy;

    this.minimapViewport.style.left = `${MathUtils.clamp(vx, 0, w - 4)}px`;
    this.minimapViewport.style.top = `${MathUtils.clamp(vy, 0, h - 4)}px`;
    this.minimapViewport.style.width = `${MathUtils.clamp(vw, 8, w)}px`;
    this.minimapViewport.style.height = `${MathUtils.clamp(vh, 8, h)}px`;
  }

  fitToView() {
    const nodes = Array.from(this.model.nodes.values());
    if (nodes.length === 0) {
      this.resetView();
      return;
    }

    const vpW = this.container.clientWidth;
    const vpH = this.container.clientHeight;
    if (!vpW || !vpH) return;

    const aabb = MathUtils.calculateAABB(nodes, 90);
    const zoomX = vpW / aabb.width;
    const zoomY = vpH / aabb.height;
    this.zoom = MathUtils.clamp(Math.min(zoomX, zoomY), 0.3, 1.15);

    this.panX = vpW / 2 - aabb.centerX * this.zoom;
    this.panY = vpH / 2 - aabb.centerY * this.zoom;

    this.updateTransformImmediate();
    requestAnimationFrame(() => {
      this.renderConnections();
      this.updateMinimap();
    });
  }

  resetView() {
    this.zoom = 1.0;
    this.panX = 60;
    this.panY = 60;
    this.updateTransformImmediate();
    this.scheduleMinimapUpdate();
  }

  zoomBy(factor) {
    const vpW = this.container.clientWidth || 800;
    const vpH = this.container.clientHeight || 600;
    const cx = vpW / 2;
    const cy = vpH / 2;
    const newZoom = MathUtils.clamp(this.zoom * factor, this.minZoom, this.maxZoom);
    this.panX = cx - (cx - this.panX) * (newZoom / this.zoom);
    this.panY = cy - (cy - this.panY) * (newZoom / this.zoom);
    this.zoom = newZoom;
    this.updateTransformImmediate();
    this.scheduleMinimapUpdate();
  }
}
