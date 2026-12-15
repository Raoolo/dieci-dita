/* Motore di una sessione di battitura: confronta i caratteri digitati con il testo
 * atteso, tiene il conto di errori, tempo, velocità e precisione.
 * Regola: un carattere sbagliato NON fa avanzare; bisogna digitare quello giusto.
 */
(function (root) {
  'use strict';

  class TypingSession {
    constructor(text, now = () => Date.now()) {
      this.text = Array.from(text);
      this.pos = 0;
      this.now = now;
      this.startedAt = null;
      this.endedAt = null;
      this.keystrokes = 0;
      this.errors = 0;
      this.errorAtPos = new Set();   // posizioni in cui c'è stato almeno un errore
      this.keyErrors = {};           // carattere atteso -> numero di errori
      this.keyHits = {};             // carattere atteso -> digitazioni corrette
      this.lastWrong = null;         // ultimo carattere sbagliato (per feedback)
    }

    get expected() { return this.text[this.pos]; }
    get done() { return this.pos >= this.text.length; }
    get started() { return this.startedAt !== null; }

    /** Inserisce un carattere digitato. Ritorna { ok, done }. */
    input(ch) {
      if (this.done) return { ok: false, done: true };
      if (this.startedAt === null) this.startedAt = this.now();
      this.keystrokes++;
      const exp = this.expected;
      if (ch === exp) {
        this.keyHits[exp] = (this.keyHits[exp] || 0) + 1;
        this.pos++;
        this.lastWrong = null;
        if (this.done) this.endedAt = this.now();
        return { ok: true, done: this.done };
      }
      this.errors++;
      this.errorAtPos.add(this.pos);
      this.keyErrors[exp] = (this.keyErrors[exp] || 0) + 1;
      this.lastWrong = ch;
      return { ok: false, done: false };
    }

    elapsedMs() {
      if (this.startedAt === null) return 0;
      return (this.endedAt ?? this.now()) - this.startedAt;
    }

    /** Statistiche correnti. WPM = (caratteri corretti / 5) al minuto. */
    stats() {
      const ms = this.elapsedMs();
      const minutes = ms / 60000;
      const correct = this.pos;
      const wpm = minutes > 0 ? (correct / 5) / minutes : 0;
      const accuracy = this.keystrokes > 0 ? (correct / this.keystrokes) * 100 : 100;
      return {
        wpm: Math.round(wpm * 10) / 10,
        cpm: minutes > 0 ? Math.round(correct / minutes) : 0,
        accuracy: Math.round(accuracy * 10) / 10,
        errors: this.errors,
        keystrokes: this.keystrokes,
        elapsedMs: ms,
        progress: this.text.length ? correct / this.text.length : 1,
      };
    }
  }

  const api = { TypingSession };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  Object.assign(root.DD, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
