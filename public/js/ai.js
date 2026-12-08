/**
 * Smart local AI opponent for Solo Hand Kirkat.
 * Tracks recent human throws and balances unpredictability with tactical sniping.
 */

export class SmartBot {
  constructor() {
    this.playerHistory = [];
  }

  reset() {
    this.playerHistory = [];
  }

  recordPlayerThrow(value) {
    this.playerHistory.push(value);
    if (this.playerHistory.length > 14) {
      this.playerHistory.shift();
    }
  }

  pickTossCall() {
    return Math.random() < 0.5 ? 'head' : 'tail';
  }

  pickTossThrow() {
    return 1 + Math.floor(Math.random() * 6);
  }

  pickTossChoice() {
    return Math.random() < 0.55 ? 'bat' : 'bowl';
  }

  pickBall(allowedThrows, botIsBatting) {
    // Early balls or pure coin flip: stay unpredictable
    if (this.playerHistory.length < 3 || Math.random() < 0.45) {
      return allowedThrows[Math.floor(Math.random() * allowedThrows.length)];
    }

    // Build frequency table from player's recent throws
    const counts = new Map();
    for (const v of allowedThrows) counts.set(v, 0);
    for (const v of this.playerHistory) {
      if (counts.has(v)) counts.set(v, counts.get(v) + 1);
    }

    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);

    if (!botIsBatting) {
      // Bot is BOWLING: slightly bias toward the player's most frequent throws to snipe an OUT
      const topChoices = sorted.slice(0, 3).map(([val]) => val);
      return topChoices[Math.floor(Math.random() * topChoices.length)];
    }

    // Bot is BATTING: avoid player's most frequent bowling picks, favor higher scoring throws
    const dangerous = new Set(sorted.slice(0, 2).map(([val]) => val));
    const safer = allowedThrows.filter((v) => !dangerous.has(v));
    const pool = safer.length > 0 ? safer : allowedThrows;
    return pool[Math.floor(Math.random() * pool.length)];
  }
}
