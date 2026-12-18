/**
 * CosyUI v2 - Sanitizer, Type Coercion, Cycle Guard & Safe Markdown Renderer
 */
export const Sanitizer = {
  /**
   * Validate whether two port types can be connected
   */
  areTypesCompatible(fromType, toType) {
    if (!fromType || !toType) return false;
    if (fromType === 'trigger' || toType === 'trigger') {
      return fromType === 'trigger' && toType === 'trigger';
    }
    if (fromType === 'any' || toType === 'any') return true;
    if (fromType === toType) return true;

    // Allow safe implicit conversions to string
    if (toType === 'string' && ['number', 'boolean', 'object', 'array'].includes(fromType)) {
      return true;
    }
    // Allow string to number coercion
    if (fromType === 'string' && toType === 'number') return true;
    return false;
  },

  /**
   * Coerce a runtime value safely to the target port type
   */
  coerceValue(val, targetType) {
    if (val === undefined || val === null) {
      switch (targetType) {
        case 'string': return '';
        case 'number': return 0;
        case 'boolean': return false;
        case 'array': return [];
        case 'object': return {};
        default: return val;
      }
    }

    switch (targetType) {
      case 'string':
        if (typeof val === 'object') {
          try { return JSON.stringify(val); } catch { return String(val); }
        }
        return String(val);
      case 'number': {
        const n = Number(val);
        return Number.isFinite(n) ? n : 0;
      }
      case 'boolean':
        if (typeof val === 'string') {
          const lower = val.trim().toLowerCase();
          return lower !== '' && lower !== 'false' && lower !== '0' && lower !== 'no';
        }
        return Boolean(val);
      case 'array':
        if (Array.isArray(val)) return val;
        if (typeof val === 'string') {
          const trimmed = val.trim();
          if (trimmed.startsWith('[')) {
            try {
              const parsed = JSON.parse(trimmed);
              if (Array.isArray(parsed)) return parsed;
            } catch {}
          }
          return trimmed ? trimmed.split(/\r?\n|,/).map(s => s.trim()).filter(Boolean) : [];
        }
        return [val];
      case 'object':
        if (typeof val === 'object' && !Array.isArray(val)) return val;
        if (typeof val === 'string') {
          try {
            const parsed = JSON.parse(val);
            if (parsed && typeof parsed === 'object') return parsed;
          } catch {}
        }
        return { value: val };
      default:
        return val;
    }
  },

  /**
   * Deeply scrub sensitive API keys/tokens before project export
   */
  scrubSensitiveKeys(obj) {
    const sensitivePattern = /(api[_-]?key|openai[_-]?key|anthropic[_-]?key|gemini[_-]?key|openrouter[_-]?key|simplejev[_-]?key|featherless[_-]?key|secret|token|password|authorization|bearer)/i;
    const seen = new WeakSet();

    function cloneAndScrub(val) {
      if (val === null || typeof val !== 'object') return val;
      if (seen.has(val)) return null;
      seen.add(val);

      if (Array.isArray(val)) {
        return val.map(cloneAndScrub);
      }

      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (sensitivePattern.test(k)) {
          continue;
        }
        out[k] = cloneAndScrub(v);
      }
      return out;
    }

    return cloneAndScrub(obj);
  },

  /**
   * Detect if connecting fromNodeId -> toNodeId creates a directed cycle
   */
  detectCycle(connections, fromNodeId, toNodeId) {
    if (fromNodeId === toNodeId) return true;
    const adj = new Map();
    const connList = connections instanceof Map ? Array.from(connections.values()) : (connections || []);

    for (const c of connList) {
      if (!adj.has(c.fromNode)) adj.set(c.fromNode, []);
      adj.get(c.fromNode).push(c.toNode);
    }

    // BFS from toNodeId to see if we can reach fromNodeId
    const visited = new Set([toNodeId]);
    const queue = [toNodeId];
    while (queue.length > 0) {
      const curr = queue.shift();
      if (curr === fromNodeId) return true;
      const neighbors = adj.get(curr) || [];
      for (const next of neighbors) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  },

  /**
   * Escape HTML special characters to prevent XSS
   */
  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  /**
   * Lightweight, safe Markdown-to-HTML renderer (zero external deps, XSS-safe)
   */
  renderSafeMarkdown(text) {
    const escaped = this.escapeHtml(text || '');
    const lines = escaped.split(/\r?\n/);
    const out = [];
    let inList = false;

    const formatInline = (line) => line
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (/^###\s+(.+)/.test(line)) {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push(`<h4>${formatInline(line.replace(/^###\s+/, ''))}</h4>`);
      } else if (/^##\s+(.+)/.test(line)) {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push(`<h3>${formatInline(line.replace(/^##\s+/, ''))}</h3>`);
      } else if (/^#\s+(.+)/.test(line)) {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push(`<h2>${formatInline(line.replace(/^#\s+/, ''))}</h2>`);
      } else if (/^[-*]\s+(.+)/.test(line)) {
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push(`<li>${formatInline(line.replace(/^[-*]\s+/, ''))}</li>`);
      } else if (line.trim() === '') {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push('<div class="md-spacer"></div>');
      } else {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push(`<p>${formatInline(line)}</p>`);
      }
    }

    if (inList) out.push('</ul>');
    return out.join('');
  }
};
