/**
 * CosyUI v2 - Game & Workflow Logic Engine
 * Polyhedral RPG dice parser, condition evaluator, conversation memory, and text/math ops.
 */
export const GameLogicEngine = {
  /**
   * Parse and roll tabletop dice notation:
   * Supports: 1d20, 3d6+4, 2d20kh1 (advantage), 2d20kl1 (disadvantage), 4d6kh3, d100-5
   */
  rollDice(expression = '1d20') {
    const clean = String(expression || '1d20').trim().toLowerCase().replace(/\s+/g, '');
    const regex = /^(\d*)d(\d+)(k[hl]\d+)?([+-]\d+)?$/;
    const match = regex.exec(clean);

    if (!match) {
      const roll = Math.floor(Math.random() * 20) + 1;
      return {
        expression: clean || '1d20',
        rolls: [roll],
        kept: [roll],
        modifier: 0,
        total: roll,
        isCrit: roll === 20,
        isFumble: roll === 1,
        summary: `Rolled 1d20: [${roll}] = ${roll}`
      };
    }

    const count = Math.min(100, Math.max(1, match[1] ? parseInt(match[1], 10) : 1));
    const sides = Math.min(1000, Math.max(2, parseInt(match[2], 10)));
    const keepStr = match[3] || '';
    const modifier = match[4] ? parseInt(match[4], 10) : 0;

    const rolls = [];
    for (let i = 0; i < count; i++) {
      rolls.push(Math.floor(Math.random() * sides) + 1);
    }

    let kept = [...rolls];
    if (keepStr) {
      const keepType = keepStr[1]; // 'h' or 'l'
      const keepCount = Math.min(count, Math.max(1, parseInt(keepStr.slice(2), 10) || 1));
      const sorted = [...rolls].sort((a, b) => (keepType === 'h' ? b - a : a - b));
      kept = sorted.slice(0, keepCount);
    }

    const sum = kept.reduce((acc, v) => acc + v, 0);
    const total = sum + modifier;
    const modDisplay = modifier > 0 ? `+${modifier}` : (modifier < 0 ? `${modifier}` : '');
    const isCrit = sides === 20 && kept.includes(20);
    const isFumble = sides === 20 && kept.every(v => v === 1);

    return {
      expression: clean,
      rolls,
      kept,
      modifier,
      total,
      isCrit,
      isFumble,
      summary: `Rolled ${clean}: [${rolls.join(', ')}]${keepStr ? ` -> kept [${kept.join(', ')}]` : ''}${modDisplay} = ${total}`
    };
  },

  /**
   * Evaluate comparison conditions between two values
   */
  evaluateCondition(left, operator, right) {
    const numA = Number(left);
    const numB = Number(right);
    const bothNumeric =
      left !== '' && right !== '' &&
      left !== null && right !== null &&
      !Number.isNaN(numA) && !Number.isNaN(numB);

    switch (operator) {
      case '==':
        return bothNumeric ? numA === numB : String(left) === String(right);
      case '!=':
        return bothNumeric ? numA !== numB : String(left) !== String(right);
      case '>':
        return bothNumeric ? numA > numB : String(left) > String(right);
      case '>=':
        return bothNumeric ? numA >= numB : String(left) >= String(right);
      case '<':
        return bothNumeric ? numA < numB : String(left) < String(right);
      case '<=':
        return bothNumeric ? numA <= numB : String(left) <= String(right);
      case 'contains':
        return String(left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
      case 'not_contains':
        return !String(left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
      case 'regex_match':
        try {
          return new RegExp(String(right ?? ''), 'i').test(String(left ?? ''));
        } catch {
          return false;
        }
      default:
        return false;
    }
  }
};

/**
 * Sliding-window conversation memory buffer
 */
export class ConversationMemory {
  constructor(maxMessages = 16) {
    this.maxMessages = Math.max(1, maxMessages);
    this.messages = [];
  }

  add(role, content) {
    if (!content) return;
    this.messages.push({
      role: role || 'user',
      content: String(content),
      timestamp: Date.now()
    });
    if (this.messages.length > this.maxMessages) {
      this.messages = this.messages.slice(-this.maxMessages);
    }
  }

  getHistory() {
    return this.messages.map(({ role, content }) => ({ role, content }));
  }

  formatTranscript() {
    return this.messages
      .map(m => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
      .join('\n\n');
  }

  clear() {
    this.messages = [];
  }
}
