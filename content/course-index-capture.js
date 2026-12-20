"use strict";

/**
 * 学习通课程题库助手 · 课程主页名称自动捕获
 *
 * 作业详情页本身不含课程名，只包含 courseId / classId / cpi。
 * 打开课程主页时，把课程名写入 courseIndex:<courseId>:<classId>:<cpi>，
 * 作业详情页再通过同一组标识解析课程名；同时补全题库中缺失的课程名。
 *
 * 只读取课程主页标题/课程名元素和 URL 标识，不读取 Cookie、Token 或题目内容。
 */

(function () {
  "use strict";

  const COURSE_INDEX_PREFIX = "courseIndex:";
  const INDEX_KEY = "questionBank:v1:index";
  const CHAPTER_PREFIX = "questionBank:v1:chapter:";
  const PENDING_PREFIX = "questionBank:v1:pending:";
  const COURSE_NAME_SELECTORS = [
    "dd.textHidden[title]",
    ".classDl dd[title]",
    "#courseName",
    ".courseName",
    ".course-name",
    ".course_name",
    ".courseTitle",
    ".course-title",
    ".course_title"
  ];
  const GENERIC_COURSE_NAMES = new Set([
    "学习通",
    "超星",
    "超星学习通",
    "学习通官网",
    "首页",
    "课程",
    "课程主页",
    "课程首页",
    "作业",
    "作业详情",
    "考试",
    "考试预览",
    "整卷预览",
    "模拟测试",
    "内存使用量",
    "内存使用"
  ]);

  function normalizeId(value) {
    return String(value == null ? "" : value)
      .replace(/\s+/g, "")
      .trim();
  }

  function cleanText(value) {
    return String(value == null ? "" : value)
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanCourseName(value) {
    let name = cleanText(value);
    if (!name) {
      return "";
    }
    name = name.replace(/^(?:课程名称|课程名|课程|当前位置)\s*[:：]\s*/, "");
    name = name.replace(/\s*[-–—_|｜]\s*(?:学习通|超星学习通|超星)\s*$/, "");
    name = name.replace(/\s*[-–—_|｜]\s*内存使用量.*$/, "");
    name = name.trim();
    if (name.length < 2 || name.length > 60) {
      return "";
    }
    const compact = name.replace(/\s+/g, "");
    if (GENERIC_COURSE_NAMES.has(compact)) {
      return "";
    }
    if (/^\d+(?:\.\d+)?\s*(?:MB|GB|KB|B)$/i.test(name)) {
      return "";
    }
    if (/[<>]/.test(name)) {
      return "";
    }
    return name;
  }

  function readCourseIdentifiers() {
    let url;
    try {
      url = new URL(location.href);
    } catch (error) {
      return null;
    }
    const path = url.pathname.toLowerCase();
    if (
      !/\/(?:mycourse\/stu|visit\/interaction)(?:\/|$)/i.test(path)
    ) {
      return null;
    }

    const params = new Map();
    url.searchParams.forEach((value, key) => {
      params.set(key.toLowerCase(), value);
    });
    const courseId = normalizeId(
      params.get("courseid") || params.get("course_id")
    );
    const classId = normalizeId(
      params.get("clazzid") ||
        params.get("classid") ||
        params.get("class_id")
    );
    const cpi = normalizeId(params.get("cpi"));
    if (!courseId || !classId) {
      return null;
    }
    return { courseId, classId, cpi };
  }

  function extractCourseName() {
    for (const selector of COURSE_NAME_SELECTORS) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch (error) {
        continue;
      }
      for (const node of nodes) {
        const candidates = [
          node.getAttribute("title"),
          node.innerText,
          node.textContent
        ];
        for (const candidate of candidates) {
          const name = cleanCourseName(candidate);
          if (name) {
            return name;
          }
        }
      }
    }
    return cleanCourseName(document.title);
  }

  function makeIndexKey(identifiers) {
    return (
      COURSE_INDEX_PREFIX +
      encodeURIComponent(identifiers.courseId) +
      ":" +
      encodeURIComponent(identifiers.classId) +
      ":" +
      encodeURIComponent(identifiers.cpi || "")
    );
  }

  function matchesIdentifiers(identifiers, item) {
    if (!item || typeof item !== "object") {
      return false;
    }
    return (
      normalizeId(item.courseId) === identifiers.courseId &&
      normalizeId(item.classId) === identifiers.classId &&
      normalizeId(item.cpi) === (identifiers.cpi || "")
    );
  }

  function normalizeJudgmentValue(value, options) {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) {
      return "";
    }
    const compact = raw.replace(/\s+/g, "");
    if (/^[A-Za-z]+$/.test(compact)) {
      return compact;
    }
    const list = Array.isArray(options) ? options : [];
    const exact = list.find(
      (option) =>
        cleanText(option && option.text).replace(/\s+/g, "") === compact
    );
    if (exact) {
      return String(exact.label || "");
    }
    const lower = compact.toLowerCase();
    const trueWords = ["对", "正确", "是", "√", "✓", "true"];
    const falseWords = ["错", "错误", "否", "×", "✗", "false"];
    let words = null;
    if (trueWords.includes(lower)) {
      words = trueWords;
    } else if (falseWords.includes(lower)) {
      words = falseWords;
    }
    if (!words) {
      return "";
    }
    const matched = list.find((option) => {
      const text = cleanText(option && option.text)
        .replace(/\s+/g, "")
        .toLowerCase();
      return words.includes(text);
    });
    return matched ? String(matched.label || "") : "";
  }

  function optionTextForLabel(label, options) {
    const list = Array.isArray(options) ? options : [];
    const target = String(label || "").toUpperCase();
    const option = list.find(
      (item) => String(item && item.label ? item.label : "").toUpperCase() === target
    );
    return option ? cleanText(option.text) : "";
  }

  function migrateLegacyJudgmentAnswers(all, updates) {
    Object.keys(all).forEach((key) => {
      if (!key.startsWith(CHAPTER_PREFIX) && !key.startsWith(PENDING_PREFIX)) {
        return;
      }
      const shard = all[key];
      if (!shard || !shard.questions || typeof shard.questions !== "object") {
        return;
      }
      let changed = false;
      Object.values(shard.questions).forEach((question) => {
        if (!question || question.type !== "judgment") {
          return;
        }
        const options = Array.isArray(question.options) ? question.options : [];

        const observation = question.importObservation;
        if (observation && typeof observation === "object") {
          const before = observation.userAnswer;
          const label = normalizeJudgmentValue(before, options);
          if (label && label !== before) {
            if (!cleanText(observation.userText)) {
              observation.userText = cleanText(before) || null;
            }
            observation.userAnswer = label;
            changed = true;
          } else if (label && !cleanText(observation.userText)) {
            observation.userText = optionTextForLabel(label, options) || null;
            changed = Boolean(observation.userText);
          }
        }

        const correct = question.correctAnswer;
        if (correct && typeof correct === "object") {
          const before = correct.value;
          const label = normalizeJudgmentValue(before, options);
          if (label && label !== before) {
            if (!cleanText(correct.text)) {
              correct.text = cleanText(before) || null;
            }
            correct.value = label;
            changed = true;
          } else if (label && !cleanText(correct.text)) {
            correct.text = optionTextForLabel(label, options) || null;
            changed = Boolean(correct.text);
          }
        }
      });
      if (changed) {
        updates[key] = shard;
      }
    });
  }

  async function backfillCourseName(identifiers, name) {
    const all = await chrome.storage.local.get(null);
    const updates = {};

    const index = all[INDEX_KEY];
    if (index && index.courses && typeof index.courses === "object") {
      let changed = false;
      Object.values(index.courses).forEach((course) => {
        if (!matchesIdentifiers(identifiers, course)) {
          return;
        }
        if (!cleanText(course.courseName)) {
          course.courseName = name;
          changed = true;
        }
        const chapters = course.chapters;
        if (chapters && typeof chapters === "object") {
          Object.values(chapters).forEach((chapter) => {
            if (chapter && !cleanText(chapter.courseName)) {
              chapter.courseName = name;
              changed = true;
            }
          });
        }
      });
      if (changed) {
        updates[INDEX_KEY] = index;
      }
    }

    Object.keys(all).forEach((key) => {
      if (!key.startsWith(CHAPTER_PREFIX) && !key.startsWith(PENDING_PREFIX)) {
        return;
      }
      const shard = all[key];
      if (!matchesIdentifiers(identifiers, shard)) {
        return;
      }
      let changed = false;
      if (!cleanText(shard.courseName)) {
        shard.courseName = name;
        changed = true;
      }
      if (shard.questions && typeof shard.questions === "object") {
        Object.values(shard.questions).forEach((question) => {
          if (question && !cleanText(question.courseName)) {
            question.courseName = name;
            changed = true;
          }
        });
      }
      if (changed) {
        updates[key] = shard;
      }
    });

    migrateLegacyJudgmentAnswers(all, updates);

    if (Object.keys(updates).length > 0) {
      await chrome.storage.local.set(updates);
    }
  }

  async function run() {
    if (
      typeof chrome === "undefined" ||
      !chrome.storage ||
      !chrome.storage.local
    ) {
      return;
    }
    const identifiers = readCourseIdentifiers();
    if (!identifiers) {
      return;
    }
    const name = extractCourseName();
    if (!name) {
      return;
    }

    const indexKey = makeIndexKey(identifiers);
    const stored = await chrome.storage.local.get(indexKey);
    const existing = stored && stored[indexKey];
    const record = {
      courseName: name,
      courseId: identifiers.courseId,
      classId: identifiers.classId,
      cpi: identifiers.cpi || null,
      updatedAt: Date.now(),
      source: "coursePage"
    };
    if (!existing || existing.courseName !== name) {
      await chrome.storage.local.set({ [indexKey]: record });
    }
    await backfillCourseName(identifiers, name);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      run().catch(() => {});
    }, { once: true });
  } else {
    run().catch(() => {});
  }
})();
