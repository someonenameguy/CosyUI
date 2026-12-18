/**
 * CosyUI v2 - Project Storage, Import/Export & Playable Standalone HTML Bundler
 * LocalStorage multi-slot persistence with metadata, debounced autosave, JSON export/import,
 * and a genuinely playable single-file HTML bundle generator.
 */
import { Sanitizer } from '../utils/sanitizer.js';
import { globalEvents } from '../utils/event-bus.js';

const STORAGE_PREFIX = 'cosyui_v2_slot_';
const SLOT_IDS = ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5'];

export class ProjectStorage {
  constructor(model, registry) {
    this.model = model;
    this.registry = registry;
    this.currentSlot = 'slot_1';
    this.autosaveEnabled = true;
    this.autosaveTimer = null;
    this.autosaveDelay = 1500;

    this.initAutosave();
  }

  initAutosave() {
    globalEvents.on('graph:changed', () => {
      if (!this.autosaveEnabled) return;
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = setTimeout(() => {
        this.saveToSlot(this.currentSlot, false);
      }, this.autosaveDelay);
    });
  }

  listSlots() {
    return SLOT_IDS.map((id, idx) => {
      try {
        if (typeof localStorage === 'undefined') {
          return { id, label: `Slot ${idx + 1}: Empty`, empty: true };
        }
        const raw = localStorage.getItem(`${STORAGE_PREFIX}${id}`);
        if (!raw) {
          return { id, label: `Slot ${idx + 1}: Empty`, empty: true };
        }
        const parsed = JSON.parse(raw);
        const title = parsed.metadata?.title || 'Untitled';
        const count = (parsed.nodes || []).length;
        const when = parsed.metadata?.updatedAt
          ? new Date(parsed.metadata.updatedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          : '';
        return {
          id,
          title,
          nodeCount: count,
          updatedAt: when,
          label: `Slot ${idx + 1}: ${title} (${count} nodes${when ? `, ${when}` : ''})`,
          empty: false
        };
      } catch {
        return { id, label: `Slot ${idx + 1}: Corrupted`, empty: true };
      }
    });
  }

  saveToSlot(slotId = 'slot_1', showToast = true) {
    this.currentSlot = slotId;
    try {
      if (typeof localStorage === 'undefined') return false;
      const data = this.model.serialize();
      localStorage.setItem(`${STORAGE_PREFIX}${slotId}`, JSON.stringify(data));
      globalEvents.emit('storage:updated', { slotId });
      if (showToast) {
        globalEvents.emit('toast', { type: 'success', message: `Saved "${data.metadata.title}" to ${slotId.replace('_', ' ').toUpperCase()}.` });
      }
      return true;
    } catch (err) {
      console.error('Failed to save to localStorage:', err);
      globalEvents.emit('toast', { type: 'error', message: 'Save failed: browser storage quota exceeded.' });
      return false;
    }
  }

  loadFromSlot(slotId = 'slot_1') {
    this.currentSlot = slotId;
    try {
      if (typeof localStorage === 'undefined') return false;
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${slotId}`);
      if (!raw) {
        globalEvents.emit('toast', { type: 'warning', message: `${slotId.replace('_', ' ').toUpperCase()} is empty.` });
        return false;
      }
      const data = JSON.parse(raw);
      this.model.deserialize(data, this.registry);
      globalEvents.emit('toast', { type: 'success', message: `Loaded "${data.metadata?.title || 'Project'}".` });
      return true;
    } catch (err) {
      console.error('Failed to load slot:', err);
      globalEvents.emit('toast', { type: 'error', message: `Load failed: ${err.message}` });
      return false;
    }
  }

  deleteSlot(slotId) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(`${STORAGE_PREFIX}${slotId}`);
      }
      globalEvents.emit('storage:updated', { slotId });
      globalEvents.emit('toast', { type: 'info', message: `Cleared ${slotId.replace('_', ' ').toUpperCase()}.` });
    } catch {}
  }

  exportJSON() {
    const cleanData = Sanitizer.scrubSensitiveKeys(this.model.serialize());
    const jsonStr = JSON.stringify(cleanData, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    const safeTitle = (this.model.metadata.title || 'cosyui-project').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    a.download = `${safeTitle}.cosyui.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    globalEvents.emit('toast', { type: 'success', message: 'Project JSON exported (API keys scrubbed).' });
  }

  async importJSON(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.nodes)) {
        throw new Error('JSON does not contain a valid CosyUI nodes array.');
      }
      this.model.deserialize(parsed, this.registry);
      globalEvents.emit('toast', { type: 'success', message: `Imported "${parsed.metadata?.title || file.name}".` });
      return true;
    } catch (err) {
      console.error('Import failed:', err);
      globalEvents.emit('toast', { type: 'error', message: `Import failed: ${err.message}` });
      return false;
    }
  }

  /**
   * Build a self-contained, playable single-file HTML bundle with an embedded micro-runtime
   */
  generateStandaloneHTML() {
    const cleanData = Sanitizer.scrubSensitiveKeys(this.model.serialize());
    const projectJSON = JSON.stringify(cleanData).replace(/<\/script>/gi, '<\\/script>');
    const safeTitle = Sanitizer.escapeHtml(cleanData.metadata?.title || 'CosyUI App');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
  <style>
    :root {
      --bg: #0f1117; --surface: #161922; --card: #1e2230; --border: #2d3348;
      --text: #f1f5f9; --muted: #94a3b8; --accent: #f59e0b;
      --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    [data-theme="parchment"] { --bg: #1c1814; --surface: #26201a; --card: #332b22; --border: #5c4d3c; --text: #f6eedc; --muted: #c7b89c; --accent: #e5a93c; }
    [data-theme="cyberpunk"] { --bg: #080912; --surface: #101225; --card: #171a36; --border: #ff2a85; --text: #e0f7ff; --muted: #8fb8d6; --accent: #00f0ff; }
    [data-theme="emerald"] { --bg: #0d1613; --surface: #12211c; --card: #182c25; --border: #2a4a3f; --text: #ecfdf5; --muted: #86b3a1; --accent: #10b981; }
    [data-theme="minimal-light"] { --bg: #f1f5f9; --surface: #ffffff; --card: #f8fafc; --border: #cbd5e1; --text: #0f172a; --muted: #475569; --accent: #2563eb; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: var(--bg); color: var(--text); font-family: var(--font); min-height: 100vh; display: flex; justify-content: center; padding: 16px; }
    .shell { width: 100%; max-width: 720px; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 16px 48px rgba(0,0,0,0.45); }
    .topbar { padding: 12px 18px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; font-weight: 600; font-size: 14px; }
    .content { padding: 16px; display: flex; flex-direction: column; gap: 12px; flex: 1; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; }
    .title { font-size: 13px; font-weight: 700; color: var(--accent); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.04em; }
    .prose { font-size: 14px; line-height: 1.65; white-space: pre-wrap; }
    .stat-row { display: flex; justify-content: space-between; font-size: 12px; font-weight: 600; margin-bottom: 6px; }
    .track { height: 10px; background: rgba(0,0,0,0.35); border-radius: 999px; overflow: hidden; }
    .fill { height: 100%; background: var(--accent); transition: width 0.3s ease; }
    .fill.hp { background: linear-gradient(90deg, #ef4444, #f43f5e); }
    .fill.mana { background: linear-gradient(90deg, #3b82f6, #06b6d4); }
    .fill.shield { background: linear-gradient(90deg, #10b981, #34d399); }
    .choices { display: flex; flex-direction: column; gap: 8px; }
    .btn { background: var(--card); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px; text-align: left; cursor: pointer; font-size: 13px; transition: border-color 0.15s; }
    .btn:hover { border-color: var(--accent); }
    .btn-primary { background: var(--accent); color: #111; border-color: transparent; font-weight: 600; text-align: center; }
    .hud-grid { display: flex; flex-wrap: wrap; gap: 8px; }
    .pill { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; font-size: 12px; display: flex; gap: 6px; }
    .chat { display: flex; flex-direction: column; min-height: 260px; max-height: 400px; }
    .msgs { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 10px 0; }
    .bubble { padding: 8px 12px; border-radius: 10px; font-size: 13px; max-width: 85%; line-height: 1.5; white-space: pre-wrap; }
    .bubble.user { align-self: flex-end; background: var(--accent); color: #111; font-weight: 500; }
    .bubble.assistant { align-self: flex-start; background: var(--surface); border: 1px solid var(--border); }
    .row { display: flex; gap: 8px; margin-top: 8px; }
    input[type="text"] { flex: 1; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; font-size: 13px; outline: none; }
    input[type="text"]:focus { border-color: var(--accent); }
  </style>
</head>
<body>
  <div class="shell" id="shell">
    <div class="topbar">
      <span>⚡ ${safeTitle}</span>
      <button class="btn" id="restartBtn" style="padding:4px 10px;font-size:12px;">Restart</button>
    </div>
    <div id="content" class="content"></div>
  </div>
  <script>
    const PROJECT = ${projectJSON};
    const vars = JSON.parse(JSON.stringify(PROJECT.variables || {}));
    const nodes = new Map((PROJECT.nodes || []).map(n => [n.id, n]));
    const conns = PROJECT.connections || [];
    const outputs = new Map();
    const widgets = new Map();

    function rollDice(expr) {
      const m = /^(\\d*)d(\\d+)([+-]\\d+)?$/i.exec(String(expr || '1d20').trim());
      if (!m) { const r = Math.floor(Math.random()*20)+1; return { total: r, summary: 'Rolled 1d20 = ' + r }; }
      const c = Math.max(1, parseInt(m[1] || '1', 10)), s = Math.max(2, parseInt(m[2], 10)), mod = parseInt(m[3] || '0', 10);
      let sum = 0; const rs = [];
      for (let i=0;i<c;i++){ const r = Math.floor(Math.random()*s)+1; rs.push(r); sum += r; }
      const total = sum + mod;
      return { total, summary: 'Rolled ' + expr + ': [' + rs.join(', ') + '] = ' + total };
    }

    function renderTpl(tpl, scope) {
      return String(tpl || '').replace(/\\{\\{\\s*([\\w.]+)\\s*\\}\\}/g, (_, p) => {
        const parts = p.split('.'); let cur = scope;
        for (const k of parts) { if (cur == null) return ''; cur = cur[k]; }
        return cur == null ? '' : (typeof cur === 'object' ? JSON.stringify(cur) : String(cur));
      });
    }

    function getIn(node, port) {
      const c = conns.find(x => x.toNode === node.id && x.toPort === port);
      if (!c) return node.properties?.[port];
      const src = nodes.get(c.fromNode);
      if (!src) return null;
      if (src.type === 'llm.prompt') {
        return renderTpl(src.properties?.template, { a: getIn(src, 'a') || '', b: getIn(src, 'b') || '', c: getIn(src, 'c') || '', var: vars });
      }
      if (src.type === 'game.var_get') return vars[src.properties?.name] ?? src.properties?.fallback;
      if (src.type === 'util.constant') return src.properties?.value;
      return outputs.get(c.fromNode + ':' + c.fromPort);
    }

    function setOut(nodeId, port, val) { outputs.set(nodeId + ':' + port, val); }

    async function fire(nodeId, outPort, depth = 0) {
      if (depth > 80) return;
      for (const c of conns.filter(x => x.fromNode === nodeId && x.fromPort === outPort)) {
        await execNode(c.toNode, depth + 1);
      }
    }

    async function execNode(nodeId, depth = 0) {
      const n = nodes.get(nodeId); if (!n) return;
      const p = n.properties || {};
      if (n.type === 'core.start' || n.type === 'core.trigger') { await fire(n.id, 'trigger', depth); }
      else if (n.type === 'core.sequence') { await fire(n.id, 'step1', depth); await fire(n.id, 'step2', depth); await fire(n.id, 'step3', depth); }
      else if (n.type === 'game.dice') {
        const r = rollDice(getIn(n, 'notation') || p.formula);
        setOut(n.id, 'total', r.total); setOut(n.id, 'summary', r.summary);
        await fire(n.id, 'trigger', depth);
      } else if (n.type === 'game.var_set') {
        const name = p.name || 'hp'; const val = getIn(n, 'value') ?? p.amount;
        if (p.operation === 'add') vars[name] = (Number(vars[name]) || 0) + Number(val || 0);
        else if (p.operation === 'subtract') vars[name] = (Number(vars[name]) || 0) - Number(val || 0);
        else vars[name] = isNaN(Number(val)) ? val : Number(val);
        syncUI(); await fire(n.id, 'trigger', depth);
      } else if (n.type === 'core.branch') {
        const a = Number(getIn(n, 'left')), b = Number(getIn(n, 'right') ?? p.compareValue);
        const ok = p.operator === '>=' ? a >= b : p.operator === '>' ? a > b : p.operator === '<=' ? a <= b : p.operator === '<' ? a < b : String(a) === String(b);
        await fire(n.id, ok ? 'onTrue' : 'onFalse', depth);
      } else if (n.type === 'llm.universal' || n.type === 'llm.mock') {
        const prompt = String(getIn(n, 'prompt') || getIn(n, 'context') || 'Continue');
        const reply = 'Action processed: "' + prompt.slice(0, 120) + '"\\n\\nThe world shifts in response to your choice. What will you do next?';
        setOut(n.id, 'text', reply); setOut(n.id, 'narrative', reply);
        await fire(n.id, n.type === 'llm.universal' ? 'onComplete' : 'trigger', depth);
      } else if (n.type === 'llm.decision' || n.type === 'llm.decision_router') {
        const stateText = String(getIn(n, 'state') || '').toLowerCase();
        const scoreOverlap = (s) => {
          const toks = String(s || '').toLowerCase().replace(/[^a-z0-9\\s]/g, ' ').split(/\\s+/).filter(t => t.length >= 3);
          let hits = 0; toks.forEach(t => { if (stateText.includes(t)) hits++; });
          return hits / Math.sqrt(toks.length || 1);
        };
        if (n.type === 'llm.decision_router') {
          const opts = [
            { port: 'routeA', raw: p.optionA },
            { port: 'routeB', raw: p.optionB },
            { port: 'routeC', raw: p.optionC }
          ].filter(o => o.raw && String(o.raw).trim()).map(o => {
            const idx = String(o.raw).indexOf(':');
            return { port: o.port, key: idx > 0 ? o.raw.slice(0, idx).trim() : o.raw.trim(), desc: idx > 0 ? o.raw.slice(idx + 1).trim() : '' };
          });
          const rawScores = opts.map(o => Math.exp(0.2 + scoreOverlap(o.key + ' ' + o.desc) * 2.5));
          const sum = rawScores.reduce((a, b) => a + b, 0) || 1;
          const probs = {}; let best = opts[0]; let bestP = -1;
          opts.forEach((o, i) => { const pr = Number((rawScores[i] / sum).toFixed(4)); probs[o.key] = pr; if (pr > bestP) { bestP = pr; best = o; } });
          setOut(n.id, 'choice', best ? best.key : ''); setOut(n.id, 'confidence', bestP); setOut(n.id, 'probabilities', probs);
          const minC = Number(p.minConfidence ?? 0.55);
          await fire(n.id, best && bestP >= minC ? best.port : 'lowConf', depth);
        } else {
          const qType = p.questionType || 'choice';
          const threshold = Number(p.threshold ?? 0.5);
          let decision = 'true', value = 0.5, conf = 0.5, passed = true;
          if (qType === 'score') {
            const levels = String(p.criteria || 'Low\\nMedium\\nHigh').split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
            const high = /urgent|critical|refund|outage|crash|broken|cancel/i.test(stateText);
            const idx = high ? levels.length - 1 : Math.floor(levels.length / 2);
            value = Number((idx * 0.92).toFixed(2)); conf = 0.78; decision = levels[idx] || String(value); passed = conf >= threshold;
          } else if (qType === 'choice') {
            const lines = String(p.criteria || 'a: Option A\\nb: Option B').split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
            const entries = lines.map(l => { const i = l.indexOf(':'); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, '']; });
            const exps = entries.map(([k, d]) => Math.exp(0.2 + scoreOverlap(k + ' ' + d) * 2.5));
            const sum = exps.reduce((a, b) => a + b, 0) || 1;
            let bi = 0; exps.forEach((v, i) => { if (v > exps[bi]) bi = i; });
            decision = entries[bi]?.[0] || ''; value = Number((exps[bi] / sum).toFixed(4)); conf = value; passed = conf >= threshold;
          } else {
            const s = scoreOverlap(p.instructions || '');
            value = Number((1 / (1 + Math.exp(-(s * 2)))).toFixed(4)); conf = Math.max(value, 1 - value); passed = value >= threshold; decision = passed ? 'true' : 'false';
          }
          setOut(n.id, 'decision', decision); setOut(n.id, 'value', value); setOut(n.id, 'confidence', conf); setOut(n.id, 'passed', passed);
          setOut(n.id, 'result', { provider: 'mock', model: 'mock-decision', decision, value, confidence: conf });
          await fire(n.id, 'onComplete', depth);
          await fire(n.id, passed ? 'onPass' : 'onFail', depth);
        }
      } else if (n.type === 'ui.story') {
        const txt = String(getIn(n, 'text') || '');
        const el = widgets.get(n.id)?.querySelector('.prose');
        if (el && txt) el.textContent = p.appendMode ? (el.textContent + '\\n\\n' + txt) : txt;
        await fire(n.id, 'trigger', depth);
      } else if (n.type === 'ui.chatbox') {
        const reply = String(getIn(n, 'reply') || '');
        const msgs = widgets.get(n.id)?.querySelector('.msgs');
        if (msgs && reply) { const b = document.createElement('div'); b.className = 'bubble assistant'; b.textContent = reply; msgs.appendChild(b); msgs.scrollTop = msgs.scrollHeight; }
      }
    }

    function syncUI() {
      for (const [id, el] of widgets.entries()) {
        const n = nodes.get(id); if (!n) continue;
        if (n.type === 'ui.stat_bar') {
          const val = Number(vars[n.properties?.variableName] ?? n.properties?.value ?? 100);
          const max = Number(n.properties?.max || 100);
          el.querySelector('.val').textContent = val + ' / ' + max;
          el.querySelector('.fill').style.width = Math.max(0, Math.min(100, (val / max) * 100)) + '%';
        } else if (n.type === 'ui.variable_display') {
          el.querySelectorAll('.pill').forEach(p => { p.querySelector('.v').textContent = vars[p.dataset.k] ?? '—'; });
        }
      }
    }

    function mount() {
      const content = document.getElementById('content');
      content.innerHTML = ''; widgets.clear();
      const uiNodes = Array.from(nodes.values()).filter(n => n.type.startsWith('ui.')).sort((a,b) => a.y - b.y);
      for (const n of uiNodes) {
        const p = n.properties || {};
        if (n.type === 'ui.theme') {
          document.body.setAttribute('data-theme', p.theme || 'cosy-dark');
          if (p.accentColor) document.documentElement.style.setProperty('--accent', p.accentColor);
          continue;
        }
        const card = document.createElement('div'); card.className = 'card';
        if (n.type === 'ui.header') {
          card.innerHTML = '<div style="font-size:18px;font-weight:700;">' + (p.title || '') + '</div><div style="font-size:13px;color:var(--muted);margin-top:4px;">' + (p.subtitle || '') + '</div>';
        } else if (n.type === 'ui.story') {
          card.innerHTML = '<div class="title">' + (p.title || 'Story') + '</div><div class="prose"></div>';
          card.querySelector('.prose').textContent = p.text || '';
        } else if (n.type === 'ui.stat_bar') {
          const val = Number(vars[p.variableName] ?? p.value ?? 100), max = Number(p.max || 100);
          card.innerHTML = '<div class="stat-row"><span>' + (p.label || 'Stat') + '</span><span class="val">' + val + ' / ' + max + '</span></div><div class="track"><div class="fill ' + (p.style || 'hp') + '" style="width:' + ((val/max)*100) + '%"></div></div>';
        } else if (n.type === 'ui.variable_display') {
          const keys = String(p.variables || '').split(',').map(s => s.trim()).filter(Boolean);
          card.innerHTML = '<div class="title">' + (p.title || 'Status') + '</div><div class="hud-grid">' + keys.map(k => '<div class="pill" data-k="' + k + '"><span style="color:var(--muted)">' + k + ':</span><strong class="v">' + (vars[k] ?? '—') + '</strong></div>').join('') + '</div>';
        } else if (n.type === 'ui.choice_buttons') {
          card.innerHTML = '<div class="title">' + (p.title || 'Choices') + '</div><div class="choices"></div>';
          const grp = card.querySelector('.choices');
          (p.choices || []).forEach((ch, idx) => {
            const b = document.createElement('button'); b.className = 'btn'; b.textContent = (idx+1) + '. ' + ch;
            b.onclick = () => { setOut(n.id, 'selected', ch); setOut(n.id, 'index', idx); fire(n.id, 'onSelect'); };
            grp.appendChild(b);
          });
        } else if (n.type === 'ui.inventory') {
          card.innerHTML = '<div class="title">' + (p.title || 'Inventory') + '</div><div class="hud-grid"></div>';
          const g = card.querySelector('.hud-grid');
          const items = Array.isArray(vars[p.variableName]) ? vars[p.variableName] : (p.items || []);
          items.forEach(it => {
            const b = document.createElement('button'); b.className = 'btn'; b.textContent = String(it);
            b.onclick = () => { setOut(n.id, 'item', String(it)); fire(n.id, 'onUse'); };
            g.appendChild(b);
          });
        } else if (n.type === 'ui.chatbox') {
          card.className = 'card chat';
          card.innerHTML = '<div class="title">' + (p.title || 'Chat') + '</div><div class="msgs"></div><div class="row"><input type="text" placeholder="' + (p.placeholder || 'Type...') + '"><button class="btn btn-primary">Send</button></div>';
          const msgs = card.querySelector('.msgs');
          if (p.welcomeMessage) { const w = document.createElement('div'); w.className = 'bubble assistant'; w.textContent = p.welcomeMessage; msgs.appendChild(w); }
          const inp = card.querySelector('input'); const send = () => { const t = inp.value.trim(); if (!t) return; const u = document.createElement('div'); u.className = 'bubble user'; u.textContent = t; msgs.appendChild(u); inp.value = ''; setOut(n.id, 'message', t); fire(n.id, 'onMessage'); };
          card.querySelector('button').onclick = send;
          inp.onkeydown = (e) => { if (e.key === 'Enter') send(); };
        } else if (n.type === 'ui.input_form') {
          card.innerHTML = '<div class="title">' + (p.label || 'Input') + '</div><div class="row"><input type="text" placeholder="' + (p.placeholder || '') + '"><button class="btn btn-primary">' + (p.buttonText || 'Submit') + '</button></div>';
          const inp = card.querySelector('input'); const sub = () => { const v = inp.value.trim(); if (!v) return; inp.value = ''; setOut(n.id, 'value', v); fire(n.id, 'onSubmit'); };
          card.querySelector('button').onclick = sub;
          inp.onkeydown = (e) => { if (e.key === 'Enter') sub(); };
        } else if (n.type === 'ui.action_button') {
          card.style.padding = '0'; card.style.border = 'none'; card.style.background = 'transparent';
          const b = document.createElement('button'); b.className = 'btn btn-primary'; b.style.width = '100%'; b.textContent = p.label || 'Action';
          b.onclick = () => fire(n.id, 'onClick');
          card.appendChild(b);
        }
        content.appendChild(card);
        widgets.set(n.id, card);
      }
    }

    document.getElementById('restartBtn').onclick = () => { Object.assign(vars, JSON.parse(JSON.stringify(PROJECT.variables || {}))); mount(); };
    mount();
  </script>
</body>
</html>`;
  }

  exportStandaloneHTML() {
    const html = this.generateStandaloneHTML();
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    const safeTitle = (this.model.metadata.title || 'cosyui-game').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    a.download = `${safeTitle}-playable.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    globalEvents.emit('toast', { type: 'success', message: 'Standalone playable HTML bundle exported!' });
  }
}
