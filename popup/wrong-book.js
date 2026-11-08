"use strict";

/**
 * 错题本存储：独立于题库和练习断点。
 *
 * 保存题目快照和最近一次错误信息，不修改题库。
 */

(function (root, factory) {
  const api = factory();
  root.WrongBook = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SCHEMA_VERSION = 1;
  const STORAGE_KEY = "questionBank:v1:wrongbook";

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function entryId(question) {
    if (!question || !question.questionKey) return null;
    return `${question.chapterKey || ""}::${question.questionKey}`;
  }

  function normalizeEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (!raw.id || !raw.question || typeof raw.question !== "object") {
      return null;
    }
    return {
      id: String(raw.id),
      questionKey: raw.questionKey || raw.question.questionKey || null,
      chapterKey: raw.chapterKey || raw.question.chapterKey || null,
      courseName: raw.courseName || raw.question.courseName || null,
      chapterName: raw.chapterName || raw.question.chapterName || null,
      question: clone(raw.question),
      lastUserAnswer: raw.lastUserAnswer || "",
      lastCorrectAnswer: raw.lastCorrectAnswer || "",
      lastResult: raw.lastResult || "incorrect",
      wrongCount: Number.isFinite(raw.wrongCount) ? raw.wrongCount : 1,
      addedAt: Number.isFinite(raw.addedAt) ? raw.addedAt : 0,
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
    };
  }

  function createWrongBookStore(options) {
    const opts = options || {};
    const storage =
      opts.storage ||
      (typeof chrome !== "undefined" && chrome.storage
        ? chrome.storage.local
        : null);
    const now = typeof opts.now === "function" ? opts.now : Date.now;

    async function readEntries() {
      if (!storage) return [];
      try {
        const result = await storage.get(STORAGE_KEY);
        const raw = result && result[STORAGE_KEY];
        if (!Array.isArray(raw)) return [];
        return raw.map(normalizeEntry).filter(Boolean);
      } catch (error) {
        return [];
      }
    }

    async function writeEntries(entries) {
      if (!storage) {
        return {
          ok: false,
          error: { code: "STORAGE_UNAVAILABLE", message: "本地存储不可用" }
        };
      }
      try {
        await storage.set({ [STORAGE_KEY]: entries });
        return { ok: true, entries };
      } catch (error) {
        return {
          ok: false,
          error: {
            code: "WRONGBOOK_SAVE_FAILED",
            message: String((error && error.message) || error)
          }
        };
      }
    }

    async function list() {
      const entries = await readEntries();
      return { ok: true, entries };
    }

    async function addMany(items) {
      const source = Array.isArray(items) ? items : [];
      const entries = await readEntries();
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      let added = 0;
      let updated = 0;
      let skipped = 0;
      for (const item of source) {
        const question = item && item.question;
        const id = entryId(question);
        if (!id) {
          skipped += 1;
          continue;
        }
        const attempt = (item && item.attempt) || {};
        const existing = byId.get(id);
        const timestamp = now();
        const next = normalizeEntry({
          id,
          questionKey: question.questionKey,
          chapterKey: question.chapterKey,
          courseName: question.courseName,
          chapterName: question.chapterName,
          question,
          lastUserAnswer: attempt.userAnswer || "",
          lastCorrectAnswer: attempt.correctAnswer || "",
          lastResult: attempt.result || "incorrect",
          wrongCount: (existing ? existing.wrongCount : 0) + 1,
          addedAt: existing ? existing.addedAt : timestamp,
          updatedAt: timestamp
        });
        if (!next) {
          skipped += 1;
          continue;
        }
        if (existing) updated += 1;
        else added += 1;
        byId.set(id, next);
      }
      const nextEntries = Array.from(byId.values()).sort(
        (a, b) => b.updatedAt - a.updatedAt
      );
      const saved = await writeEntries(nextEntries);
      if (!saved.ok) return saved;
      return {
        ok: true,
        added,
        updated,
        skipped,
        entries: nextEntries
      };
    }

    async function remove(id) {
      const entries = await readEntries();
      const next = entries.filter((entry) => entry.id !== id);
      const saved = await writeEntries(next);
      return saved.ok
        ? { ok: true, removed: entries.length - next.length, entries: next }
        : saved;
    }

    async function clear() {
      return writeEntries([]);
    }

    return { list, addMany, remove, clear, STORAGE_KEY };
  }

  return {
    SCHEMA_VERSION,
    STORAGE_KEY,
    createWrongBookStore,
    normalizeEntry
  };
});
