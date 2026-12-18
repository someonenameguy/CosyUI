/**
 * CosyUI v2 - Main Application Bootstrap
 * Wires GraphModel, GraphView, GraphRuntime, PlayerView, Storage, Console, Context Menu & Responsive UI.
 */
import { GraphModel } from './engine/graph-model.js';
import { GraphView } from './engine/graph-view.js';
import { GraphRuntime } from './engine/runtime.js';
import { UniversalLLMClient } from './engine/llm-client.js';
import { PlayerView } from './player/player-view.js';
import { NodeRegistry, clearAllMemoryBuffers } from './nodes/node-definitions.js';
import { ProjectStorage } from './storage/project-storage.js';
import { ProjectTemplates } from './storage/templates.js';
import { Sanitizer } from './utils/sanitizer.js';
import { globalEvents } from './utils/event-bus.js';

class CosyApp {
  constructor() {
    this.model = new GraphModel();
    this.registry = new NodeRegistry();
    this.llmClient = new UniversalLLMClient();
    this.storage = new ProjectStorage(this.model, this.registry);

    this.initDOM();
    this.initViews();
    this.initHeaderAndLayout();
    this.initToolbarAndConsole();
    this.initPalette();
    this.initContextMenu();
    this.initModals();
    this.initToasts();

    // Load default Fantasy RPG template
    this.loadTemplate('template_rpg');
  }

  initDOM() {
    this.appEl = document.getElementById('app');
    this.canvasContainer = document.getElementById('canvasContainer');
    this.graphWorld = document.getElementById('graphWorld');
    this.svgLayer = document.getElementById('svgLayer');
    this.nodesLayer = document.getElementById('nodesLayer');
    this.minimapCanvas = document.getElementById('minimapCanvas');
    this.minimapViewport = document.getElementById('minimapViewport');
    this.playerPane = document.getElementById('playerPane');
    this.playerContent = document.getElementById('playerContent');
    this.paneResizer = document.getElementById('paneResizer');
    this.projectTitle = document.getElementById('projectTitle');
    this.zoomReadout = document.getElementById('zoomReadout');
    this.contextMenu = document.getElementById('contextMenu');
  }

  initViews() {
    this.playerView = new PlayerView(this.playerContent, this.playerPane, this.model);
    this.graphView = new GraphView(
      this.canvasContainer,
      this.graphWorld,
      this.svgLayer,
      this.nodesLayer,
      this.minimapCanvas,
      this.minimapViewport,
      this.model,
      this.registry
    );
    this.runtime = new GraphRuntime(this.model, this.registry, this.llmClient, this.playerView);
  }

  initHeaderAndLayout() {
    this.projectTitle.addEventListener('change', () => {
      this.model.metadata.title = this.projectTitle.value.trim() || 'Untitled CosyUI Project';
      this.model.pushHistorySnapshot();
      globalEvents.emit('graph:changed', { reason: 'title_changed' });
    });

    const setMode = (mode) => {
      this.appEl.className = `mode-${mode}`;
      document.querySelectorAll('.segment-btn').forEach(btn => btn.classList.remove('active'));
      if (mode === 'editor') document.getElementById('viewBtnEditor').classList.add('active');
      else if (mode === 'player') document.getElementById('viewBtnPlayer').classList.add('active');
      else document.getElementById('viewBtnSplit').classList.add('active');

      requestAnimationFrame(() => {
        this.graphView.updateTransform();
        this.graphView.renderConnections();
        this.graphView.updateMinimap();
      });
    };

    // On narrow mobile screens, default to Player view so it's immediately clean
    if (window.innerWidth <= 960) {
      setMode('player');
    }

    document.getElementById('viewBtnEditor').addEventListener('click', () => setMode('editor'));
    document.getElementById('viewBtnSplit').addEventListener('click', () => setMode('split'));
    document.getElementById('viewBtnPlayer').addEventListener('click', () => setMode('player'));

    // Global keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '1') { e.preventDefault(); setMode('editor'); }
        else if (e.key === '2') { e.preventDefault(); setMode('split'); }
        else if (e.key === '3') { e.preventDefault(); setMode('player'); }
        else if (e.key.toLowerCase() === 'z') {
          if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
          e.preventDefault();
          if (e.shiftKey) this.model.redo(this.registry);
          else this.model.undo(this.registry);
        } else if (e.key.toLowerCase() === 'y') {
          if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
          e.preventDefault();
          this.model.redo(this.registry);
        }
      }
    });

    // Resizable split divider
    let isResizing = false;
    this.paneResizer.addEventListener('pointerdown', (e) => {
      isResizing = true;
      this.paneResizer.classList.add('dragging');
      this.paneResizer.setPointerCapture(e.pointerId);
    });

    window.addEventListener('pointermove', (e) => {
      if (!isResizing) return;
      const appRect = this.appEl.getBoundingClientRect();
      const newWidth = Math.max(300, Math.min(820, appRect.right - e.clientX));
      this.playerPane.style.width = `${newWidth}px`;
      this.graphView.scheduleMinimapUpdate();
    });

    window.addEventListener('pointerup', () => {
      if (!isResizing) return;
      isResizing = false;
      this.paneResizer.classList.remove('dragging');
      this.graphView.renderConnections();
    });

    // Run / Stop controls
    const runBtn = document.getElementById('btnRunTrigger');
    const stopBtn = document.getElementById('btnStopTrigger');
    const statusDot = document.getElementById('playerStatusDot');
    const statusText = document.getElementById('playerStatusText');

    runBtn.addEventListener('click', () => this.runtime.runGraph());
    stopBtn.addEventListener('click', () => this.runtime.stopExecution());

    globalEvents.on('runtime:state', ({ running }) => {
      runBtn.style.display = running ? 'none' : 'inline-flex';
      stopBtn.style.display = running ? 'inline-flex' : 'none';
      statusDot.classList.toggle('running', running);
      statusText.textContent = running ? 'Running...' : 'Player Ready';
    });

    // Restart Player & reset variables
    document.getElementById('btnRestartPlayer').addEventListener('click', () => {
      this.runtime.stopExecution();
      clearAllMemoryBuffers();
      this.model.resetVariables();
      this.playerView.rebuildPlayerUI();
      this.renderVariablesTable();
      globalEvents.emit('toast', { type: 'info', message: 'Player state & variables reset.' });
    });

    // Template selector
    const templateSelector = document.getElementById('templateSelector');
    templateSelector.addEventListener('change', () => {
      const key = templateSelector.value;
      if (key) {
        this.loadTemplate(key);
        templateSelector.value = '';
      }
    });
  }

  initToolbarAndConsole() {
    const undoBtn = document.getElementById('toolBtnUndo');
    const redoBtn = document.getElementById('toolBtnRedo');

    undoBtn.addEventListener('click', () => this.model.undo(this.registry));
    redoBtn.addEventListener('click', () => this.model.redo(this.registry));

    globalEvents.on('history:changed', ({ canUndo, canRedo }) => {
      undoBtn.disabled = !canUndo;
      redoBtn.disabled = !canRedo;
    });

    globalEvents.on('graph:viewport_changed', ({ zoom }) => {
      if (this.zoomReadout) {
        this.zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
      }
    });

    document.getElementById('toolBtnZoomIn').addEventListener('click', () => this.graphView.zoomBy(1.18));
    document.getElementById('toolBtnZoomOut').addEventListener('click', () => this.graphView.zoomBy(0.84));
    document.getElementById('toolBtnFit').addEventListener('click', () => this.graphView.fitToView());
    document.getElementById('toolBtnLayout').addEventListener('click', () => {
      this.model.autoLayout();
      setTimeout(() => this.graphView.fitToView(), 60);
    });
    document.getElementById('toolBtnClear').addEventListener('click', () => {
      if (confirm('Clear all nodes and cables from the canvas?')) {
        this.model.clear();
      }
    });

    // Console Drawer
    const consoleDrawer = document.getElementById('consoleDrawer');
    const toggleBtn = document.getElementById('toolBtnConsole');
    const logsBody = document.getElementById('consoleLogsBody');
    const varsBody = document.getElementById('consoleVarsBody');
    const tabs = consoleDrawer.querySelectorAll('.console-tab');

    const toggleConsole = (force) => {
      const open = force !== undefined ? force : !consoleDrawer.classList.contains('open');
      consoleDrawer.classList.toggle('open', open);
      toggleBtn.classList.toggle('active', open);
      if (open) this.renderVariablesTable();
    };

    toggleBtn.addEventListener('click', () => toggleConsole());
    document.getElementById('btnCloseConsole').addEventListener('click', () => toggleConsole(false));
    document.getElementById('btnClearConsole').addEventListener('click', () => {
      logsBody.innerHTML = '';
    });

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const isLogs = tab.dataset.tab === 'logs';
        logsBody.style.display = isLogs ? 'block' : 'none';
        varsBody.style.display = isLogs ? 'none' : 'block';
        if (!isLogs) this.renderVariablesTable();
      });
    });

    globalEvents.on('runtime:log', ({ level, message, time }) => {
      const row = document.createElement('div');
      row.className = `console-line level-${level}`;
      row.innerHTML = `<span class="console-time">[${Sanitizer.escapeHtml(time)}]</span><span class="console-msg">${Sanitizer.escapeHtml(message)}</span>`;
      logsBody.appendChild(row);
      while (logsBody.children.length > 150) logsBody.firstChild.remove();
      logsBody.scrollTop = logsBody.scrollHeight;
    });

    globalEvents.on('variable:changed', () => this.renderVariablesTable());
    globalEvents.on('graph:deserialized', () => this.renderVariablesTable());
  }

  renderVariablesTable() {
    const varsBody = document.getElementById('consoleVarsBody');
    if (!varsBody) return;
    const entries = Object.entries(this.model.variables || {});
    if (entries.length === 0) {
      varsBody.innerHTML = '<div style="color:var(--cosy-text-subtle);padding:8px;">No active variables in this project.</div>';
      return;
    }
    const rows = entries.map(([k, v]) =>
      `<tr><td><code>${Sanitizer.escapeHtml(k)}</code></td><td>${Sanitizer.escapeHtml(typeof v === 'object' ? JSON.stringify(v) : String(v))}</td></tr>`
    ).join('');
    varsBody.innerHTML = `<table class="var-table"><thead><tr><th>Variable</th><th>Current Value</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  loadTemplate(templateKey) {
    const template = ProjectTemplates[templateKey];
    if (!template) return;
    clearAllMemoryBuffers();
    this.model.deserialize(template, this.registry);
    this.projectTitle.value = template.metadata.title;
    setTimeout(() => this.graphView.fitToView(), 60);
    globalEvents.emit('toast', { type: 'success', message: `Loaded "${template.metadata.title}"` });
  }

  // --- Quick-Add Node Palette ---
  initPalette() {
    const palette = document.getElementById('nodeSearchPalette');
    const searchInput = document.getElementById('paletteSearchInput');
    const resultsList = document.getElementById('paletteResultsList');
    const categoryTabs = document.getElementById('paletteCategoryTabs');
    const openBtn = document.getElementById('btnOpenAddPalette');

    let currentCategory = 'all';
    let spawnPosition = { x: 240, y: 180 };

    this.showPalette = (clientX, clientY) => {
      const rect = this.canvasContainer.getBoundingClientRect();
      if (clientX !== undefined && clientY !== undefined) {
        const px = Math.max(12, Math.min(clientX - rect.left, rect.width - 324));
        const py = Math.max(12, Math.min(clientY - rect.top, rect.height - 420));
        palette.style.left = `${px}px`;
        palette.style.top = `${py}px`;
        spawnPosition = this.graphView.clientToWorld(clientX, clientY);
      } else {
        palette.style.left = '24px';
        palette.style.top = '56px';
        spawnPosition = this.graphView.clientToWorld(rect.left + rect.width * 0.45, rect.top + rect.height * 0.35);
      }
      palette.style.display = 'flex';
      searchInput.value = '';
      renderResults();
      searchInput.focus();
    };

    const hidePalette = () => { palette.style.display = 'none'; };

    openBtn.addEventListener('click', () => this.showPalette());

    this.canvasContainer.addEventListener('dblclick', (e) => {
      if (e.target === this.canvasContainer || e.target === this.graphWorld || e.target === this.svgLayer) {
        this.showPalette(e.clientX, e.clientY);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === ' ' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        this.showPalette();
      } else if (e.key === 'Escape') {
        hidePalette();
        this.hideContextMenu();
        this.closeAllModals();
      }
    });

    document.addEventListener('pointerdown', (e) => {
      if (!palette.contains(e.target) && !openBtn.contains(e.target)) {
        hidePalette();
      }
      if (!this.contextMenu.contains(e.target)) {
        this.hideContextMenu();
      }
    });

    categoryTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.palette-tab');
      if (!tab) return;
      categoryTabs.querySelectorAll('.palette-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentCategory = tab.dataset.category;
      renderResults();
    });

    searchInput.addEventListener('input', () => renderResults());

    const renderResults = () => {
      resultsList.innerHTML = '';
      const query = searchInput.value.toLowerCase().trim();
      let nodes = this.registry.getByCategory(currentCategory);
      if (query) {
        nodes = nodes.filter(n =>
          n.title.toLowerCase().includes(query) ||
          n.type.toLowerCase().includes(query) ||
          n.category.toLowerCase().includes(query)
        );
      }

      if (nodes.length === 0) {
        resultsList.innerHTML = '<div style="padding:14px;font-size:12px;color:var(--cosy-text-subtle);text-align:center;">No matching nodes</div>';
        return;
      }

      for (const nodeDef of nodes) {
        const item = document.createElement('div');
        item.className = 'palette-item';
        item.innerHTML = `
          <div class="palette-item-left">
            <span class="palette-item-icon">${Sanitizer.escapeHtml(nodeDef.icon || '◆')}</span>
            <div>
              <div class="palette-item-title">${Sanitizer.escapeHtml(nodeDef.title)}</div>
              <div class="palette-item-desc">${Sanitizer.escapeHtml(nodeDef.type)}</div>
            </div>
          </div>
          <span class="palette-item-category">${Sanitizer.escapeHtml(nodeDef.category)}</span>
        `;
        item.addEventListener('click', () => {
          this.model.addNode(nodeDef.type, nodeDef, Math.round(spawnPosition.x), Math.round(spawnPosition.y));
          hidePalette();
        });
        resultsList.appendChild(item);
      }
    };
  }

  // --- Right-Click Context Menu ---
  initContextMenu() {
    globalEvents.on('canvas:contextmenu', ({ clientX, clientY, nodeId }) => {
      this.contextMenu.innerHTML = '';
      const addItem = (label, onClick, danger = false) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctx-item${danger ? ' danger' : ''}`;
        btn.textContent = label;
        btn.addEventListener('click', () => {
          this.hideContextMenu();
          onClick();
        });
        this.contextMenu.appendChild(btn);
      };
      const addSep = () => {
        const sep = document.createElement('div');
        sep.className = 'ctx-sep';
        this.contextMenu.appendChild(sep);
      };

      if (nodeId) {
        const node = this.model.nodes.get(nodeId);
        if (node?.definition?.execute) {
          addItem('▶ Run from this Node', () => this.runtime.runFromNode(nodeId));
        }
        addItem('Duplicate Node', () => this.model.duplicateNode(nodeId, this.registry));
        addSep();
        addItem('Delete Node', () => this.model.removeNode(nodeId), true);
      } else {
        addItem('+ Add Node Here', () => this.showPalette(clientX, clientY));
        addSep();
        addItem('Fit All Nodes', () => this.graphView.fitToView());
        addItem('Auto-Arrange Layout', () => {
          this.model.autoLayout();
          setTimeout(() => this.graphView.fitToView(), 60);
        });
        addItem('Reset View (100%)', () => this.graphView.resetView());
      }

      const menuW = 195;
      const menuH = 180;
      const x = Math.min(clientX, window.innerWidth - menuW);
      const y = Math.min(clientY, window.innerHeight - menuH);
      this.contextMenu.style.left = `${Math.max(8, x)}px`;
      this.contextMenu.style.top = `${Math.max(8, y)}px`;
      this.contextMenu.classList.add('open');
    });
  }

  hideContextMenu() {
    this.contextMenu.classList.remove('open');
  }

  // --- Modals ---
  initModals() {
    document.getElementById('btnSettingsModal').addEventListener('click', () => {
      this.populateSettingsForm();
      this.openModal('modalSettings');
    });

    document.getElementById('btnStorageModal').addEventListener('click', () => {
      this.refreshStorageSlots();
      this.openModal('modalStorage');
    });

    document.getElementById('btnHelpModal').addEventListener('click', () => {
      this.openModal('modalHelp');
    });

    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => this.closeModal(btn.dataset.close));
    });

    document.querySelectorAll('.cosy-modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this.closeModal(backdrop.id);
      });
    });

    // Save LLM API Settings
    document.getElementById('btnSaveSettings').addEventListener('click', () => {
      const s = this.llmClient.settings;
      s.defaultProvider = document.getElementById('settingDefaultProvider').value;
      s.openAiKey = document.getElementById('settingOpenAiKey').value.trim();
      s.anthropicKey = document.getElementById('settingAnthropicKey').value.trim();
      s.geminiKey = document.getElementById('settingGeminiKey').value.trim();
      s.openRouterKey = document.getElementById('settingOpenRouterKey').value.trim();
      s.ollamaUrl = document.getElementById('settingOllamaUrl').value.trim();
      s.customUrl = document.getElementById('settingCustomUrl').value.trim();
      s.customApiKey = document.getElementById('settingCustomApiKey').value.trim();
      s.customModel = document.getElementById('settingCustomModel').value.trim();
      s.defaultDecisionProvider = document.getElementById('settingDefaultDecisionProvider').value;
      s.defaultDecisionModel = document.getElementById('settingDefaultDecisionModel').value.trim();
      s.simpleJevUrl = document.getElementById('settingSimpleJevUrl').value.trim();
      s.simpleJevApiKey = document.getElementById('settingSimpleJevApiKey').value.trim();
      s.mockFallback = document.getElementById('settingMockFallback').checked;
      this.llmClient.saveSettings();
      this.closeModal('modalSettings');
    });

    // Storage Actions
    document.getElementById('btnSaveSlot').addEventListener('click', () => {
      const slot = document.getElementById('storageSlotSelect').value;
      this.storage.saveToSlot(slot);
      this.refreshStorageSlots();
    });

    document.getElementById('btnLoadSlot').addEventListener('click', () => {
      const slot = document.getElementById('storageSlotSelect').value;
      if (this.storage.loadFromSlot(slot)) {
        this.projectTitle.value = this.model.metadata.title;
        setTimeout(() => this.graphView.fitToView(), 60);
        this.closeModal('modalStorage');
      }
    });

    document.getElementById('btnDeleteSlot').addEventListener('click', () => {
      const slot = document.getElementById('storageSlotSelect').value;
      this.storage.deleteSlot(slot);
      this.refreshStorageSlots();
    });

    document.getElementById('toggleAutosave').addEventListener('change', (e) => {
      this.storage.autosaveEnabled = e.target.checked;
    });

    document.getElementById('btnExportJson').addEventListener('click', () => this.storage.exportJSON());

    document.getElementById('importJsonFileInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (file) {
        const ok = await this.storage.importJSON(file);
        e.target.value = '';
        if (ok) {
          this.projectTitle.value = this.model.metadata.title;
          setTimeout(() => this.graphView.fitToView(), 60);
          this.closeModal('modalStorage');
        }
      }
    });

    document.getElementById('btnExportBundle').addEventListener('click', () => this.storage.exportStandaloneHTML());
    globalEvents.on('storage:updated', () => this.refreshStorageSlots());
  }

  refreshStorageSlots() {
    const select = document.getElementById('storageSlotSelect');
    if (!select) return;
    const prev = select.value || this.storage.currentSlot;
    select.innerHTML = '';
    for (const slot of this.storage.listSlots()) {
      const opt = document.createElement('option');
      opt.value = slot.id;
      opt.textContent = slot.label;
      if (slot.id === prev) opt.selected = true;
      select.appendChild(opt);
    }
  }

  populateSettingsForm() {
    const s = this.llmClient.settings;
    document.getElementById('settingDefaultProvider').value = s.defaultProvider || 'mock';
    document.getElementById('settingOpenAiKey').value = s.openAiKey || '';
    document.getElementById('settingAnthropicKey').value = s.anthropicKey || '';
    document.getElementById('settingGeminiKey').value = s.geminiKey || '';
    document.getElementById('settingOpenRouterKey').value = s.openRouterKey || '';
    document.getElementById('settingOllamaUrl').value = s.ollamaUrl || 'http://localhost:11434';
    document.getElementById('settingCustomUrl').value = s.customUrl || '';
    document.getElementById('settingCustomApiKey').value = s.customApiKey || '';
    document.getElementById('settingCustomModel').value = s.customModel || '';
    document.getElementById('settingDefaultDecisionProvider').value = s.defaultDecisionProvider || 'mock';
    document.getElementById('settingDefaultDecisionModel').value = s.defaultDecisionModel || '';
    document.getElementById('settingSimpleJevUrl').value = s.simpleJevUrl || 'https://api.featherless.ai/v1/classifier';
    document.getElementById('settingSimpleJevApiKey').value = s.simpleJevApiKey || '';
    document.getElementById('settingMockFallback').checked = s.mockFallback !== false;
  }

  openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }

  closeAllModals() {
    document.querySelectorAll('.cosy-modal-backdrop').forEach(m => m.classList.remove('open'));
  }

  initToasts() {
    const container = document.getElementById('toastContainer');
    globalEvents.on('toast', ({ type = 'info', message = '' }) => {
      const toast = document.createElement('div');
      toast.className = `cosy-toast toast-${type}`;
      const icons = { success: '✓', error: '✕', warning: '!', info: 'i' };
      toast.innerHTML = `<strong style="opacity:0.85;">${icons[type] || 'i'}</strong><span>${Sanitizer.escapeHtml(message)}</span>`;
      container.appendChild(toast);

      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(8px)';
        setTimeout(() => toast.remove(), 220);
      }, 3200);
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.cosyApp = new CosyApp();
});
