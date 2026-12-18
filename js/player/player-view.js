/**
 * CosyUI v2 - Dynamic Frontend Player UI Engine
 * Renders custom player interfaces directly from UI Graph Nodes, with scoped theming,
 * safe markdown rendering, live token streaming, and two-way variable binding.
 */
import { globalEvents } from '../utils/event-bus.js';
import { Sanitizer } from '../utils/sanitizer.js';

export class PlayerView {
  constructor(mountContainer, playerPaneEl, model) {
    this.container = mountContainer;
    this.playerPaneEl = playerPaneEl || mountContainer.parentElement;
    this.model = model;
    this.renderedWidgets = new Map(); // nodeId -> DOM element
    this.activeStreams = new Map();   // widgetNodeId -> { bubbleEl | proseEl, lastSourceId, finishedText }

    this.initEvents();
  }

  initEvents() {
    globalEvents.on('graph:deserialized', () => this.rebuildPlayerUI());
    globalEvents.on('graph:cleared', () => this.rebuildPlayerUI());
    globalEvents.on('node:added', (node) => {
      if (node.type.startsWith('ui.')) this.rebuildPlayerUI();
    });
    globalEvents.on('node:removed', () => this.rebuildPlayerUI());
    globalEvents.on('node:property_changed', ({ nodeId }) => {
      const node = this.model.nodes.get(nodeId);
      if (node && node.type.startsWith('ui.')) {
        if (node.type === 'ui.theme') {
          this.applyThemeConfig(node.properties);
        } else {
          this.updateWidget(node);
        }
      }
    });
    globalEvents.on('variable:changed', ({ name, value }) => {
      this.handleVariableChange(name, value);
    });
  }

  rebuildPlayerUI() {
    this.container.innerHTML = '';
    this.renderedWidgets.clear();
    this.activeStreams.clear();
    this.resetThemeToDefault();

    const uiNodes = [];
    for (const node of this.model.nodes.values()) {
      if (node.type.startsWith('ui.')) {
        uiNodes.push(node);
      }
    }

    if (uiNodes.length === 0) {
      this.container.innerHTML = `
        <div class="player-empty-state">
          <div class="empty-icon">◐</div>
          <h4>No Frontend UI Nodes Yet</h4>
          <p>Add <strong>UI Widgets</strong> on the graph canvas (Chatbox, Story, Stat Bars, Choice Buttons, Inventory, Theme) to build your custom frontend interface.</p>
        </div>
      `;
      return;
    }

    // Apply theme nodes first
    const themeNodes = uiNodes.filter(n => n.type === 'ui.theme');
    for (const tn of themeNodes) {
      this.applyThemeConfig(tn.properties);
    }

    // Sort visible UI widgets by vertical (then horizontal) canvas position
    const visibleNodes = uiNodes
      .filter(n => n.type !== 'ui.theme')
      .sort((a, b) => (a.y - b.y) || (a.x - b.x));

    for (const node of visibleNodes) {
      const widget = this.createWidget(node);
      if (widget) {
        this.container.appendChild(widget);
        this.renderedWidgets.set(node.id, widget);
      }
    }
  }

  resetThemeToDefault() {
    if (!this.playerPaneEl) return;
    this.playerPaneEl.setAttribute('data-player-theme', 'cosy-dark');
    this.playerPaneEl.setAttribute('data-player-font', 'sans');
    this.playerPaneEl.setAttribute('data-player-layout', 'stack');
    this.playerPaneEl.style.removeProperty('--player-accent');
  }

  applyThemeConfig(props = {}) {
    if (!this.playerPaneEl) return;
    this.playerPaneEl.setAttribute('data-player-theme', props.theme || 'cosy-dark');
    this.playerPaneEl.setAttribute('data-player-font', props.fontStyle || 'sans');
    this.playerPaneEl.setAttribute('data-player-layout', props.layout || 'stack');
    if (props.accentColor) {
      this.playerPaneEl.style.setProperty('--player-accent', props.accentColor);
    }
  }

  createWidget(node) {
    switch (node.type) {
      case 'ui.header': return this.createHeaderWidget(node);
      case 'ui.story': return this.createStoryWidget(node);
      case 'ui.stat_bar': return this.createStatBarWidget(node);
      case 'ui.variable_display': return this.createVariableDisplayWidget(node);
      case 'ui.inventory': return this.createInventoryWidget(node);
      case 'ui.choice_buttons': return this.createChoiceButtonsWidget(node);
      case 'ui.chatbox': return this.createChatboxWidget(node);
      case 'ui.input_form': return this.createInputFormWidget(node);
      case 'ui.action_button': return this.createActionButtonWidget(node);
      default: return null;
    }
  }

  // --- Live Streaming API for LLM Nodes ---
  beginStream(widgetNodeId, sourceNodeId) {
    const widget = this.renderedWidgets.get(widgetNodeId);
    const node = this.model.nodes.get(widgetNodeId);
    if (!widget || !node) return null;

    if (node.type === 'ui.chatbox') {
      const messagesEl = widget.querySelector('.chatbox-messages');
      if (!messagesEl) return null;
      const bubble = document.createElement('div');
      bubble.className = 'chat-bubble assistant streaming';
      bubble.innerHTML = '<span class="typing-cursor"></span>';
      messagesEl.appendChild(bubble);
      messagesEl.scrollTop = messagesEl.scrollHeight;

      const streamState = { bubble, sourceNodeId, finishedText: null };
      this.activeStreams.set(widgetNodeId, streamState);

      return {
        update: (fullText) => {
          bubble.innerHTML = Sanitizer.renderSafeMarkdown(fullText) + '<span class="typing-cursor"></span>';
          messagesEl.scrollTop = messagesEl.scrollHeight;
        },
        finish: (finalText) => {
          bubble.classList.remove('streaming');
          bubble.innerHTML = Sanitizer.renderSafeMarkdown(finalText);
          messagesEl.scrollTop = messagesEl.scrollHeight;
          streamState.finishedText = finalText;
        }
      };
    }

    if (node.type === 'ui.story') {
      const proseEl = widget.querySelector('.ui-story-prose');
      if (!proseEl) return null;
      const appendMode = Boolean(node.properties.appendMode);
      let targetEl = proseEl;
      if (appendMode) {
        const entry = document.createElement('div');
        entry.className = 'ui-story-entry streaming';
        proseEl.appendChild(entry);
        targetEl = entry;
      } else {
        proseEl.classList.add('streaming');
      }

      const streamState = { targetEl, sourceNodeId, finishedText: null };
      this.activeStreams.set(widgetNodeId, streamState);

      return {
        update: (fullText) => {
          targetEl.innerHTML = Sanitizer.renderSafeMarkdown(fullText) + '<span class="typing-cursor"></span>';
        },
        finish: (finalText) => {
          targetEl.classList.remove('streaming');
          targetEl.innerHTML = Sanitizer.renderSafeMarkdown(finalText);
          streamState.finishedText = finalText;
        }
      };
    }

    return null;
  }

  // --- UI Header Widget ---
  createHeaderWidget(node) {
    const el = document.createElement('div');
    el.className = 'ui-header-card span-full';
    el.id = `widget_${node.id}`;
    el.innerHTML = `
      <div class="ui-header-top">
        <h3 class="ui-header-title">${Sanitizer.escapeHtml(node.properties.title || 'CosyUI App')}</h3>
        ${node.properties.badge ? `<span class="ui-header-badge">${Sanitizer.escapeHtml(node.properties.badge)}</span>` : ''}
      </div>
      ${node.properties.subtitle ? `<p class="ui-header-subtitle">${Sanitizer.escapeHtml(node.properties.subtitle)}</p>` : ''}
    `;
    return el;
  }

  updateHeaderWidget(nodeId, title, subtitle, badge) {
    const el = this.renderedWidgets.get(nodeId);
    if (!el) return;
    const t = el.querySelector('.ui-header-title');
    if (t && title) t.textContent = title;
    const s = el.querySelector('.ui-header-subtitle');
    if (s && subtitle) s.textContent = subtitle;
    const b = el.querySelector('.ui-header-badge');
    if (b && badge) b.textContent = badge;
  }

  // --- UI Story Widget ---
  createStoryWidget(node) {
    const card = document.createElement('div');
    card.className = 'ui-story-card span-full';
    card.id = `widget_${node.id}`;

    const title = document.createElement('div');
    title.className = 'ui-story-title';
    title.textContent = node.properties.title || 'Chronicle';

    const prose = document.createElement('div');
    prose.className = 'ui-story-prose';
    prose.innerHTML = Sanitizer.renderSafeMarkdown(node.properties.text || '');

    card.appendChild(title);
    card.appendChild(prose);
    return card;
  }

  updateStoryWidget(nodeId, text, append = false) {
    // If this exact text was just streamed into this story card, skip duplicate insert
    const stream = this.activeStreams.get(nodeId);
    if (stream && stream.finishedText === text) {
      this.activeStreams.delete(nodeId);
      return;
    }

    const card = this.renderedWidgets.get(nodeId);
    if (!card) return;
    const prose = card.querySelector('.ui-story-prose');
    if (!prose) return;

    if (append) {
      const entry = document.createElement('div');
      entry.className = 'ui-story-entry';
      entry.innerHTML = Sanitizer.renderSafeMarkdown(text);
      prose.appendChild(entry);
    } else {
      prose.innerHTML = Sanitizer.renderSafeMarkdown(text);
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // --- UI Stat Bar Widget ---
  createStatBarWidget(node) {
    const group = document.createElement('div');
    group.className = 'ui-stat-bar-group';
    group.id = `widget_${node.id}`;

    const labelText = node.properties.label || 'Health';
    const varName = node.properties.variableName || 'hp';
    const maxVal = Number(node.properties.max || 100);
    const currentVal = this.model.variables[varName] !== undefined
      ? Number(this.model.variables[varName])
      : Number(node.properties.value ?? 100);
    const styleClass = node.properties.style || 'hp';
    const pct = Math.max(0, Math.min(100, (currentVal / (maxVal || 1)) * 100));

    group.innerHTML = `
      <div class="ui-stat-header">
        <span class="ui-stat-label">${Sanitizer.escapeHtml(labelText)}</span>
        <span class="stat-value-text">${currentVal} / ${maxVal}</span>
      </div>
      <div class="ui-stat-track">
        <div class="ui-stat-fill ${Sanitizer.escapeHtml(styleClass)}" style="width: ${pct}%;"></div>
      </div>
    `;
    return group;
  }

  updateStatBar(nodeId, currentVal, maxVal) {
    const group = this.renderedWidgets.get(nodeId);
    if (!group) return;
    const valText = group.querySelector('.stat-value-text');
    const fill = group.querySelector('.ui-stat-fill');
    const safeMax = maxVal || 100;
    const clamped = Math.max(0, currentVal);
    if (valText) valText.textContent = `${clamped} / ${safeMax}`;
    if (fill) {
      const pct = Math.max(0, Math.min(100, (clamped / safeMax) * 100));
      fill.style.width = `${pct}%`;
    }
  }

  // --- UI Variable HUD Display ---
  createVariableDisplayWidget(node) {
    const panel = document.createElement('div');
    panel.className = 'ui-hud-panel span-full';
    panel.id = `widget_${node.id}`;

    const title = document.createElement('div');
    title.className = 'ui-section-label';
    title.textContent = node.properties.title || 'Status';

    const grid = document.createElement('div');
    grid.className = 'ui-hud-grid';

    const varNames = String(node.properties.variables || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    for (const vName of varNames) {
      const pill = document.createElement('div');
      pill.className = 'ui-hud-pill';
      pill.dataset.varName = vName;
      const val = this.model.variables[vName] !== undefined ? this.model.variables[vName] : '—';
      pill.innerHTML = `
        <span class="hud-key">${Sanitizer.escapeHtml(vName)}</span>
        <span class="hud-val">${Sanitizer.escapeHtml(typeof val === 'object' ? JSON.stringify(val) : String(val))}</span>
      `;
      grid.appendChild(pill);
    }

    panel.appendChild(title);
    panel.appendChild(grid);
    return panel;
  }

  // --- UI Inventory Grid ---
  createInventoryWidget(node) {
    const panel = document.createElement('div');
    panel.className = 'ui-inventory-panel span-full';
    panel.id = `widget_${node.id}`;

    const title = document.createElement('div');
    title.className = 'ui-section-label';
    title.textContent = node.properties.title || 'Inventory';

    const grid = document.createElement('div');
    grid.className = 'ui-inventory-grid';

    const varName = node.properties.variableName || 'inventory';
    const items = Array.isArray(this.model.variables[varName])
      ? this.model.variables[varName]
      : (Array.isArray(node.properties.items) ? node.properties.items : []);
    this.renderInventorySlots(grid, items, node.id);

    panel.appendChild(title);
    panel.appendChild(grid);
    return panel;
  }

  renderInventorySlots(gridEl, items, nodeId) {
    gridEl.innerHTML = '';
    if (!items || items.length === 0) {
      gridEl.innerHTML = '<span class="ui-muted-note">Empty</span>';
      return;
    }

    const icons = {
      sword: '⚔', blade: '⚔', potion: '✦', torch: '☀', shield: '◈',
      key: '⚷', gold: '◉', scroll: '▤', book: '▤', ring: '◎', medkit: '✚'
    };

    for (const item of items) {
      const itemName = typeof item === 'object' ? (item.name || 'Item') : String(item);
      const qty = typeof item === 'object' ? (item.qty || 1) : 1;

      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'ui-inventory-slot';
      slot.title = `Click to use ${itemName}`;

      let icon = '◆';
      const lower = itemName.toLowerCase();
      for (const [key, sym] of Object.entries(icons)) {
        if (lower.includes(key)) { icon = sym; break; }
      }

      slot.innerHTML = `
        <span class="slot-item-icon">${icon}</span>
        <span class="slot-item-name">${Sanitizer.escapeHtml(itemName)}</span>
        ${qty > 1 ? `<span class="slot-item-qty">×${qty}</span>` : ''}
      `;

      slot.addEventListener('click', () => {
        globalEvents.emit('player:item_clicked', { item: itemName, nodeId });
      });

      gridEl.appendChild(slot);
    }
  }

  // --- UI Choice Buttons ---
  createChoiceButtonsWidget(node) {
    const wrap = document.createElement('div');
    wrap.className = 'ui-choice-wrap span-full';
    wrap.id = `widget_${node.id}`;

    if (node.properties.title) {
      const label = document.createElement('div');
      label.className = 'ui-section-label';
      label.textContent = node.properties.title;
      wrap.appendChild(label);
    }

    const group = document.createElement('div');
    group.className = 'ui-choice-group';
    const choices = Array.isArray(node.properties.choices) ? node.properties.choices : [];
    this.renderChoiceButtons(group, choices, node.id);

    wrap.appendChild(group);
    return wrap;
  }

  updateChoiceButtons(nodeId, choices) {
    const wrap = this.renderedWidgets.get(nodeId);
    if (!wrap) return;
    const group = wrap.querySelector('.ui-choice-group');
    if (group) this.renderChoiceButtons(group, choices, nodeId);
  }

  renderChoiceButtons(groupEl, choices, nodeId) {
    groupEl.innerHTML = '';
    const list = Array.isArray(choices) ? choices : [];
    list.forEach((choiceText, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ui-choice-btn';
      btn.innerHTML = `
        <span class="choice-hotkey">${index + 1}</span>
        <span class="choice-text">${Sanitizer.escapeHtml(String(choiceText))}</span>
      `;
      btn.addEventListener('click', () => {
        globalEvents.emit('player:choice_selected', { choice: String(choiceText), index, nodeId });
      });
      groupEl.appendChild(btn);
    });
  }

  // --- UI Chatbox ---
  createChatboxWidget(node) {
    const box = document.createElement('div');
    box.className = 'ui-chatbox span-full';
    box.id = `widget_${node.id}`;

    const header = document.createElement('div');
    header.className = 'chatbox-header';
    header.innerHTML = `
      <span>${Sanitizer.escapeHtml(node.properties.title || 'AI Assistant')}</span>
      <span class="chatbox-status">Ready</span>
    `;

    const messages = document.createElement('div');
    messages.className = 'chatbox-messages';

    if (node.properties.welcomeMessage) {
      const welcome = document.createElement('div');
      welcome.className = 'chat-bubble assistant';
      welcome.innerHTML = Sanitizer.renderSafeMarkdown(node.properties.welcomeMessage);
      messages.appendChild(welcome);
    }

    const inputRow = document.createElement('div');
    inputRow.className = 'chatbox-input-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'chatbox-input';
    input.placeholder = node.properties.placeholder || 'Type your message...';

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'chatbox-send-btn';
    sendBtn.textContent = 'Send';

    const doSend = () => {
      const text = input.value.trim();
      if (!text) return;
      this.appendChatMessage(messages, 'user', text);
      input.value = '';
      globalEvents.emit('player:chat_sent', { text, nodeId: node.id });
    };

    sendBtn.addEventListener('click', doSend);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        doSend();
      }
    });

    inputRow.appendChild(input);
    inputRow.appendChild(sendBtn);

    box.appendChild(header);
    box.appendChild(messages);
    box.appendChild(inputRow);
    return box;
  }

  appendChatMessage(messagesEl, role, content) {
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${role}`;
    bubble.innerHTML = role === 'assistant'
      ? Sanitizer.renderSafeMarkdown(content)
      : Sanitizer.escapeHtml(content);
    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
  }

  addAssistantMessage(nodeId, text) {
    const stream = this.activeStreams.get(nodeId);
    if (stream && stream.finishedText === text) {
      this.activeStreams.delete(nodeId);
      return;
    }

    const box = this.renderedWidgets.get(nodeId);
    if (!box) return;
    const messagesEl = box.querySelector('.chatbox-messages');
    if (messagesEl) {
      this.appendChatMessage(messagesEl, 'assistant', text);
    }
  }

  // --- UI Input Form ---
  createInputFormWidget(node) {
    const card = document.createElement('div');
    card.className = 'ui-input-form span-full';
    card.id = `widget_${node.id}`;

    if (node.properties.label) {
      const lbl = document.createElement('label');
      lbl.className = 'ui-section-label';
      lbl.textContent = node.properties.label;
      card.appendChild(lbl);
    }

    const row = document.createElement('div');
    row.className = 'ui-input-form-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'chatbox-input';
    input.placeholder = node.properties.placeholder || 'Enter value...';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chatbox-send-btn';
    btn.textContent = node.properties.buttonText || 'Submit';

    const submit = () => {
      const val = input.value.trim();
      if (!val) return;
      globalEvents.emit('player:form_submitted', { value: val, nodeId: node.id });
      input.value = '';
    };

    btn.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });

    row.appendChild(input);
    row.appendChild(btn);
    card.appendChild(row);
    return card;
  }

  // --- UI Action Button ---
  createActionButtonWidget(node) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ui-action-btn variant-${node.properties.variant || 'primary'}`;
    btn.id = `widget_${node.id}`;
    btn.textContent = node.properties.label || 'Trigger Action';
    btn.addEventListener('click', () => {
      globalEvents.emit('player:button_clicked', { nodeId: node.id });
    });
    return btn;
  }

  // --- Reactive Variable Updates ---
  handleVariableChange(name, value) {
    for (const [nodeId, widget] of this.renderedWidgets.entries()) {
      const node = this.model.nodes.get(nodeId);
      if (!node) continue;

      if (node.type === 'ui.stat_bar' && node.properties.variableName === name) {
        this.updateStatBar(nodeId, Number(value), Number(node.properties.max || 100));
      } else if (node.type === 'ui.inventory' && node.properties.variableName === name) {
        const grid = widget.querySelector('.ui-inventory-grid');
        if (grid && Array.isArray(value)) {
          this.renderInventorySlots(grid, value, nodeId);
        }
      } else if (node.type === 'ui.variable_display') {
        const pill = widget.querySelector(`.ui-hud-pill[data-var-name="${name}"] .hud-val`);
        if (pill) {
          pill.textContent = typeof value === 'object' ? JSON.stringify(value) : String(value);
        }
      }
    }
  }

  updateWidget(node) {
    const existing = this.renderedWidgets.get(node.id);
    if (!existing) return;
    const fresh = this.createWidget(node);
    if (fresh) {
      existing.replaceWith(fresh);
      this.renderedWidgets.set(node.id, fresh);
    }
  }
}
