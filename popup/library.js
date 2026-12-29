"use strict";

(function () {
  const Bank = globalThis.QuestionBank;
  const Storage = globalThis.QuestionBankStorage;
  const Practice = globalThis.QuestionPractice;

  const state = {
    store: null,
    courses: [],
    chapters: [],
    questions: [],
    selectedCourseKey: "",
    selectedChapterKey: "",
    questionPage: 1,
    questionPageSize: 50,
    searchTimer: null,
    pending: [],
    pendingTargetCourse: "",
    pendingTargetChapters: [],
    backup: null,
    wrongStore: null,
    wrong: [],
    collapsedCourses: {},
    practice: {
      courses: [],
      chapters: [],
      scope: "selected",
      selectedChapterKeys: [],
      session: null,
      index: 0,
      answers: [],
      selection: [],
      submitted: false,
      startedAt: 0,
      wrongCandidates: [],
      resume: null
    }
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function text(value, fallback) {
    return value == null || value === "" ? fallback || "" : String(value);
  }

  function typeLabel(type) {
    return type === "multiple_choice"
      ? "多选题"
      : type === "judgment"
      ? "判断题"
      : "单选题";
  }

  function pathOf(raw) {
    try {
      return new URL(String(raw || "")).pathname || "";
    } catch (error) {
      return "";
    }
  }

  function toast(message, error) {
    const box = byId("toast");
    box.hidden = false;
    box.textContent = message;
    box.className = error ? "toast is-error" : "toast";
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
      box.hidden = true;
    }, 4200);
  }

  function setStatus(message) {
    byId("global-status").textContent = message;
  }

  function getStore() {
    if (state.store) return state.store;
    if (!Storage) {
      toast("题库模块未加载。", true);
      return null;
    }
    state.store = Storage.createStorage({
      storage: chrome.storage.local,
      now: Date.now,
      locks: navigator.locks || null
    });
    return state.store;
  }

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }

  function switchView(view) {
    document.querySelectorAll(".nav-button").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.view === view);
    });
    document.querySelectorAll(".view").forEach((section) => {
      section.classList.toggle("is-active", section.id === `view-${view}`);
    });
    if (view === "pending") loadPending();
    if (view === "practice") loadPracticeCourses();
    if (view === "wrong") loadWrongBook();
  }

  async function refreshLibrary() {
    const store = getStore();
    if (!store) return;
    setStatus("正在读取本地题库…");
    const result = await store.getCourses();
    if (!result.ok) {
      byId("library-meta").textContent = `${result.error.code}：${result.error.message}`;
      byId("library-stats").textContent = "";
      byId("full-question-list").textContent = "";
      byId("full-question-list").append(
        el("p", "empty", "题库读取失败。")
      );
      setStatus("题库读取失败");
      return;
    }
    state.courses = result.courses || [];
    if (result.indexRecovered) {
      toast("索引缺失或损坏，已从章节数据自动重建。", false);
    }
    let courseKey = state.selectedCourseKey;
    if (!state.courses.some((course) => course.courseKey === courseKey)) {
      courseKey = state.courses[0]?.courseKey || "";
    }
    state.selectedCourseKey = courseKey;
    renderCourseList();
    await loadChapters(courseKey);
    setStatus(
      `已连接本地题库 · ${state.courses.length} 门课程`
    );
  }

  function wordHash(value) {
    let hash = 0x811c9dc5;
    const text = String(value || "");
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
  }

  function setWordImportStatus(text, warning) {
    const status = byId("word-import-status");
    if (!status) return;
    status.hidden = !text;
    status.textContent = text || "";
    status.className = warning ? "hint library-warning" : "hint";
  }

  async function importWordFile(file) {
    if (!file) return;
    if (!globalThis.WordBank) {
      setWordImportStatus("Word 解析模块未加载。", true);
      return;
    }
    setWordImportStatus(`正在读取 ${file.name}…`);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await globalThis.WordBank.parseDocx(buffer, {
        filename: file.name
      });
      if (!parsed.ok) {
        setWordImportStatus(parsed.error || "没有解析到题目。", true);
        return;
      }
      const chapterLines = parsed.chapters
        .map(
          (chapter) =>
            `${chapter.name}：${chapter.questions.length} 题`
        )
        .join("\n");
      const warningText = parsed.warnings.length
        ? `\n\n有 ${parsed.warnings.length} 处未完整解析，将跳过。`
        : "";
      const confirmed = window.confirm(
        `题库名称：${parsed.courseName}\n` +
          `共 ${parsed.total} 题，${parsed.chapters.length} 个章节\n\n` +
          `${chapterLines}${warningText}\n\n确认导入本地题库？`
      );
      if (!confirmed) {
        setWordImportStatus("已取消导入。");
        return;
      }
      const hash = wordHash(parsed.courseName);
      const courseId = `word_${hash}`;
      const classId = "word";
      const cpi = `word_${hash}`;
      const items = [];
      parsed.chapters.forEach((chapter) => {
        const chapterId = `word_${wordHash(
          `${parsed.courseName}\u0001${chapter.name}`
        )}`;
        chapter.questions.forEach((question) => {
          items.push({
            question: {
              type: question.type,
              number: question.number,
              stem: question.stem,
              stemTextStatus: "ok",
              textStatus: "ok",
              options: question.options,
              answer: question.answer,
              analysis: question.analysis || null,
              sourceTitle: parsed.courseName,
              sourceUrl: "",
              chapterId,
              chapterIdSource: "word",
              chapterIdStatus: "stable",
              chapterLinkStatus: "direct",
              chapterFrameStatus: "stable"
            },
            context: {
              courseId,
              classId,
              cpi,
              courseName: parsed.courseName,
              chapterId,
              chapterIdSource: "word",
              chapterIdStatus: "stable",
              chapterLinkStatus: "direct",
              chapterName: chapter.name,
              parentChapterName: parsed.courseName,
              pageType: "word",
              now: Date.now()
            }
          });
        });
      });
      const store = getStore();
      const duplicateResult = await store.findDuplicateGroups(items);
      if (!duplicateResult.ok) {
        setWordImportStatus(
          duplicateResult.error?.message || "重复题检查失败。",
          true
        );
        return;
      }
      let saveItems = items;
      let replaces = [];
      if (duplicateResult.groups.length > 0) {
        if (!globalThis.DuplicateReview) {
          setWordImportStatus("重复题选择弹窗未加载。", true);
          return;
        }
        setWordImportStatus(
          `检测到 ${duplicateResult.groups.length} 组重复题目，请选择处理方式…`
        );
        const decisions = await globalThis.DuplicateReview.open(
          duplicateResult.groups
        );
        if (!decisions) {
          setWordImportStatus("已取消导入。");
          return;
        }
        const decisionPlan = globalThis.DuplicateReview.apply(
          items,
          duplicateResult.groups,
          decisions
        );
        saveItems = decisionPlan.items;
        replaces = decisionPlan.deletes;
      }
      setWordImportStatus(`正在导入 ${saveItems.length} 道题…`);
      const result = await store.saveOfficialBatch(saveItems);
      if (!result.ok) {
        setWordImportStatus(
          result.error?.message || "Word 题库导入失败。",
          true
        );
        return;
      }
      let replacedCount = 0;
      if (replaces.length > 0) {
        const deleted = await store.deleteQuestions(replaces);
        if (deleted.ok) replacedCount = deleted.removed || 0;
      }
      await refreshLibrary();
      const course = state.courses.find(
        (item) => item.courseName === parsed.courseName
      );
      if (course) {
        state.selectedCourseKey = course.courseKey;
        state.selectedChapterKey = "";
        await loadChapters(course.courseKey);
        const firstChapter = state.chapters.find(
          (item) => item.chapterName === parsed.chapters[0].name
        );
        if (firstChapter) {
          state.selectedChapterKey = firstChapter.chapterKey;
          await loadQuestions(firstChapter.chapterKey);
        }
      }
      const skippedByUser =
        items.length - saveItems.length;
      setWordImportStatus(
        `导入完成：${parsed.courseName} · 新增 ${result.added}，更新 ${result.updated}` +
          (skippedByUser ? `，用户跳过新题 ${skippedByUser}` : "") +
          (replacedCount ? `，替换删除原题 ${replacedCount}` : "") +
          (result.skipped ? `，跳过 ${result.skipped}` : "")
      );
    } catch (error) {
      setWordImportStatus(
        `Word 导入失败：${String((error && error.message) || error)}`,
        true
      );
    } finally {
      const input = byId("word-file");
      if (input) input.value = "";
    }
  }

  function renderChapterButtons(container) {
    state.chapters.forEach((chapter) => {
      const button = el("button", "list-button chapter-button");
      button.type = "button";
      button.classList.toggle(
        "is-active",
        chapter.chapterKey === state.selectedChapterKey
      );
      button.append(
        document.createTextNode(text(chapter.chapterName, "未命名章节"))
      );
      button.append(document.createElement("br"));
      button.append(
        el(
          "small",
          "",
          `${chapter.questionCount || 0} 道题${
            chapter.parentChapterName
              ? ` · 上级：${chapter.parentChapterName}`
              : ""
          }`
        )
      );
      button.addEventListener("click", () => {
        state.selectedChapterKey = chapter.chapterKey;
        renderCourseList();
        loadQuestions(chapter.chapterKey);
      });
      container.append(button);
    });
  }

  async function dedupeLibrary() {
    if (
      !window.confirm(
        "将清理同一课程不同章节中的重复题，只保留最早保存的一道。是否继续？"
      )
    ) {
      return;
    }
    setStatus("正在清理重复题…");
    try {
      const result = await getStore().dedupeAllCourses();
      if (!result.ok) {
        setStatus(`清理失败：${result.error.code} - ${result.error.message}`);
        toast(`清理失败：${result.error.message}`, true);
        return;
      }
      await refreshLibrary();
      setStatus(
        `重复题清理完成：移除 ${result.removed} 道，涉及 ${result.duplicateGroups} 组，删除空章节 ${result.chaptersRemoved} 个。`
      );
      toast(
        `清理完成：移除 ${result.removed} 道重复题，保留每道题最早保存的一份。`
      );
    } catch (error) {
      setStatus(`清理失败：${error.message}`);
      toast(`清理失败：${error.message}`, true);
    }
  }

  function renderCourseList() {
    const list = byId("course-list");
    list.textContent = "";
    if (!state.courses.length) {
      list.append(el("p", "hint", "还没有本地课程。请先在弹窗中保存题目。"));
      return;
    }
    state.courses.forEach((course) => {
      const group = el("div", "course-group");
      const button = el("button", "list-button course-button");
      const selected = course.courseKey === state.selectedCourseKey;
      const collapsed = selected && Boolean(state.collapsedCourses[course.courseKey]);
      button.type = "button";
      button.classList.toggle("is-active", selected);
      button.classList.toggle("is-collapsed", collapsed);
      button.setAttribute("aria-expanded", String(selected && !collapsed));
      button.title = selected
        ? collapsed
          ? "点击展开章节"
          : "点击收起章节"
        : "点击查看该课程";
      button.append(
        el("span", "course-button__name", text(course.courseName, "未命名课程"))
      );
      button.append(
        el(
          "small",
          "",
          `${course.chapterCount || 0} 个章节${
            course.courseId ? ` · ${course.courseId}` : ""
          }`
        )
      );
      button.addEventListener("click", async () => {
        if (course.courseKey === state.selectedCourseKey) {
          state.collapsedCourses[course.courseKey] = !state.collapsedCourses[
            course.courseKey
          ];
          renderCourseList();
          return;
        }
        state.selectedCourseKey = course.courseKey;
        state.selectedChapterKey = "";
        state.chapters = [];
        state.chapterError = "";
        state.collapsedCourses[course.courseKey] = false;
        renderCourseList();
        await loadChapters(course.courseKey);
      });
      group.append(button);

      if (selected && !collapsed) {
        const chapterList = el("div", "chapter-list");
        if (state.chapterError) {
          chapterList.append(el("p", "hint", state.chapterError));
        } else if (!state.chapters.length) {
          chapterList.append(el("p", "hint", "正在读取章节…"));
        } else {
          renderChapterButtons(chapterList);
        }
        group.append(chapterList);
      }
      list.append(group);
    });
  }

  async function loadChapters(courseKey) {
    const store = getStore();
    state.chapters = [];
    state.questions = [];
    state.chapterError = "";
    if (!courseKey) {
      renderCourseList();
      renderQuestions();
      return;
    }
    const result = await store.getChapters(courseKey);
    if (!result.ok) {
      state.chapterError = result.error.message;
      renderCourseList();
      renderQuestions();
      return;
    }
    state.chapters = result.chapters || [];
    if (!state.chapters.length) {
      state.chapterError = "该课程没有章节。";
      renderCourseList();
      renderQuestions();
      return;
    }
    if (
      !state.chapters.some(
        (chapter) => chapter.chapterKey === state.selectedChapterKey
      )
    ) {
      state.selectedChapterKey = state.chapters[0].chapterKey;
    }
    renderCourseList();
    await loadQuestions(state.selectedChapterKey);
  }

  async function loadQuestions(chapterKey) {
    const store = getStore();
    const result = await store.getQuestions(chapterKey);
    if (!result.ok) {
      state.questions = [];
      byId("library-title").textContent = "题目读取失败";
      byId("library-meta").textContent = `${result.error.code}：${result.error.message}`;
      renderQuestions();
      return;
    }
    state.questions = result.questions || [];
    state.questionPage = 1;
    const chapter = state.chapters.find(
      (item) => item.chapterKey === chapterKey
    );
    byId("library-title").textContent =
      chapter?.chapterName || "未命名章节";
    byId("library-meta").textContent = chapter
      ? `上级：${chapter.parentChapterName || "无"} · ${chapter.chapterId || "无章节 ID"}`
      : "";
    renderQuestions();
  }

  function renderQuestions() {
    const search = byId("question-search").value.trim().toLowerCase();
    const type = byId("type-filter").value || "all";
    const questions = state.questions.filter((question) => {
      if (type !== "all" && question.type !== type) return false;
      if (!search) return true;
      const haystack = [
        question.stem,
        ...(question.options || []).map((option) => option.text),
        question.chapterName,
        question.courseName
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(search);
    });

    byId("library-stats").textContent = "";
    const stat = (value, label) =>
      byId("library-stats").append(
        (() => {
          const node = el("span", "stat-pill");
          const strong = document.createElement("strong");
          strong.textContent = String(value);
          node.append(strong, document.createTextNode(` ${label}`));
          return node;
        })()
      );
    stat(state.questions.length, "道题");
    stat(
      state.questions.filter((q) => q.correctAnswer?.value).length,
      "有正确答案"
    );
    stat(
      state.questions.filter((q) => q.verification === "frame_unverified").length,
      "未验证"
    );
    stat(
      state.questions.filter((q) => q.identityQuality === "partial").length,
      "部分可读"
    );

    const list = byId("full-question-list");
    list.textContent = "";
    const pagination = byId("question-pagination");
    if (!questions.length) {
      pagination.hidden = true;
      list.append(
        el(
          "p",
          "empty",
          state.questions.length ? "没有符合筛选条件的题目。" : "当前章节没有题目。"
        )
      );
      return;
    }
    const pageSize = state.questionPageSize || 50;
    const totalPages = Math.max(1, Math.ceil(questions.length / pageSize));
    state.questionPage = Math.min(
      totalPages,
      Math.max(1, state.questionPage || 1)
    );
    const start = (state.questionPage - 1) * pageSize;
    const pageQuestions = questions.slice(start, start + pageSize);
    byId("question-page-info").textContent =
      `第 ${state.questionPage} / ${totalPages} 页`;
    byId("question-page-total").textContent =
      `共 ${questions.length} 题 · 每页 ${pageSize} 题`;
    byId("question-prev").disabled = state.questionPage <= 1;
    byId("question-next").disabled = state.questionPage >= totalPages;
    pagination.hidden = false;
    pageQuestions.forEach((question) =>
      list.append(renderQuestionCard(question))
    );
  }

  function scheduleSearchRender() {
    if (state.searchTimer) {
      clearTimeout(state.searchTimer);
    }
    state.searchTimer = setTimeout(() => {
      state.searchTimer = null;
      state.questionPage = 1;
      renderQuestions();
    }, 250);
  }

  function renderQuestionCard(question, options) {
    const opts = options || {};
    const card = el("article", "question-card");
    const head = el("div", "question-card__head");
    const number = el(
      "span",
      "badge",
      `第 ${question.number == null ? "?" : question.number} 题`
    );
    const type = el("span", "badge badge--ok", typeLabel(question.type));
    const verification = el(
      "span",
      question.verification === "frame_unverified" ||
        question.verification === "identity_unverified"
        ? "badge badge--warn"
        : "badge",
      question.verification === "frame_unverified"
        ? "未验证章节"
        : question.verification === "identity_unverified"
        ? "未验证身份"
        : "已验证"
    );
    head.append(number, type, verification);
    if (opts.actions) head.append(opts.actions);

    const stem = el(
      "h3",
      "",
      question.stem || "（题干文字受保护或不可读）"
    );
    card.append(head, stem);

    const optionList = el("ul", "question-options");
    (question.options || []).forEach((option) => {
      const item = el("li", "question-option");
      item.append(
        el("span", "option-label", option.label || ""),
        el(
          "span",
          "",
          option.text ||
            (option.textStatus === "ok" ? "" : "（文字不可读）")
        )
      );
      optionList.append(item);
    });
    card.append(optionList);

    const correct =
      question.correctAnswer?.status === "visible" &&
      question.correctAnswer?.value
        ? `${question.correctAnswer.value}${
            question.correctAnswer.text
              ? `（${question.correctAnswer.text}）`
              : ""
          }`
        : "未公布/未知";
    const answer = el("div", "answer-box");
    const answerLabel = document.createElement("strong");
    answerLabel.textContent = "正确答案：";
    answer.append(answerLabel, document.createTextNode(correct));
    if (question.teacherAnalysis?.text) {
      const analysis = el(
        "div",
        "analysis",
        `教师解析：${question.teacherAnalysis.text}`
      );
      answer.append(analysis);
    }
    card.append(answer);

    const meta = el(
      "p",
      "question-meta",
      `${text(question.courseName, "未知课程")} · ${
        question.chapterName || "未知章节"
      } · 来源：${question.source?.title || question.source?.path || "未知"}`
    );
    card.append(meta);
    return card;
  }

  async function rebuildIndex() {
    const store = getStore();
    const result = await store.rebuildIndexes();
    if (!result.ok) {
      toast(`${result.error.code}：${result.error.message}`, true);
      return;
    }
    toast("索引已重建。", false);
    await refreshLibrary();
  }

  /* ---------- 练习 ---------- */

  function practiceScope() {
    const select = byId("practice-scope");
    const selected = Array.from(select.options || []).find(
      (option) => option.selected
    );
    const value = select.value || (selected && selected.value);
    return value === "course" ? "course" : "selected";
  }

  function practiceStatusText() {
    if (practiceScope() === "selected") {
      return state.practice.chapters.length
        ? `自选章节：已选 ${state.practice.selectedChapterKeys.length} / ${state.practice.chapters.length} 个，顺序练习按勾选先后出题。`
        : "当前课程没有可练习章节。";
    }
    if (practiceScope() === "course") {
      return state.practice.chapters.length
        ? `本课程合并题库：${state.practice.chapters.length} 个章节。`
        : "当前课程没有可合并练习的章节。";
    }
    return state.practice.chapters.length
      ? `${state.practice.chapters.length} 个章节可练习。`
      : "当前课程没有可练习章节。";
  }

  function updatePracticeScopeUi() {
    const scope = practiceScope();
    byId("practice-chapter-field").hidden = scope !== "chapter";
    byId("practice-chapter-picker").hidden = scope !== "selected";
    byId("practice-chapter").disabled = scope !== "chapter";
  }

  function renderPracticeChapterPicker() {
    const picker = byId("practice-chapter-picker");
    picker.textContent = "";
    const head = el("div", "chapter-picker__head");
    const title = el("span", "", "选择章节（点击先后顺序即出题顺序）");
    const selectAll = el("button", "text-button", "全选");
    selectAll.type = "button";
    const clear = el("button", "text-button", "清空");
    clear.type = "button";
    head.append(title, selectAll, clear);
    picker.append(
      head,
      el(
        "div",
        "chapter-picker__hint",
        "点击章节后左侧方框会显示 1、2、3 出题顺序；取消后重新勾选会排到末尾。随机练习仍会打乱题目。"
      )
    );

    const sync = () => {
      const checkedKeys = Array.from(
        picker.querySelectorAll("input[type=checkbox]")
      )
        .filter((input) => input.checked)
        .map((input) => input.value);
      const previous = state.practice.selectedChapterKeys || [];
      const next = previous.filter((key) => checkedKeys.includes(key));
      checkedKeys.forEach((key) => {
        if (!next.includes(key)) next.push(key);
      });
      state.practice.selectedChapterKeys = next.filter((key) =>
        state.practice.chapters.some((chapter) => chapter.chapterKey === key)
      );
      picker.querySelectorAll(".chapter-picker__item").forEach((item) => {
        const order = state.practice.selectedChapterKeys.indexOf(
          item.dataset.chapterKey
        );
        item.classList.toggle("is-selected", order >= 0);
        const badge = item.querySelector(".chapter-picker__order");
        if (badge) {
          badge.textContent = order >= 0 ? String(order + 1) : "";
          badge.title = order >= 0 ? `出题顺序：第 ${order + 1} 个` : "";
        }
      });
      byId("practice-status").textContent = practiceStatusText();
      updatePracticeStartState();
    };
    selectAll.addEventListener("click", () => {
      picker.querySelectorAll("input[type=checkbox]").forEach((input) => {
        input.checked = true;
      });
      sync();
    });
    clear.addEventListener("click", () => {
      picker.querySelectorAll("input[type=checkbox]").forEach((input) => {
        input.checked = false;
      });
      sync();
    });

    state.practice.chapters.forEach((chapter) => {
      const item = el("label", "chapter-picker__item");
      item.dataset.chapterKey = chapter.chapterKey;
      const input = document.createElement("input");
      input.type = "checkbox";
      input.className = "chapter-picker__input";
      input.value = chapter.chapterKey;
      input.checked = state.practice.selectedChapterKeys.includes(
        chapter.chapterKey
      );
      input.addEventListener("change", sync);
      const order = el("span", "chapter-picker__order", "");
      order.setAttribute("aria-hidden", "true");
      const label = el(
        "span",
        "chapter-picker__label",
        `${chapter.chapterName || "未命名章节"}（${
          chapter.questionCount || 0
        } 题）`
      );
      item.append(
        input,
        order,
        label
      );
      picker.append(item);
    });
    sync();
    updatePracticeScopeUi();
  }

  function updatePracticeStartState() {
    const scope = practiceScope();
    if (scope === "selected") {
      byId("practice-start").disabled =
        state.practice.selectedChapterKeys.length === 0;
      return;
    }
    if (scope === "course") {
      byId("practice-start").disabled =
        !byId("practice-course").value ||
        state.practice.chapters.length === 0;
      return;
    }
    byId("practice-start").disabled = !byId("practice-chapter").value;
  }

  async function loadPracticeCourses() {
    const store = getStore();
    const result = await store.getCourses();
    if (!result.ok) {
      byId("practice-status").textContent = result.error.message;
      return;
    }
    state.practice.courses = result.courses || [];
    setSelectValue(byId("practice-scope"), state.practice.scope);
    fillSelect(
      byId("practice-course"),
      state.practice.courses,
      "courseKey",
      "courseName",
      "选择课程"
    );
    if (state.practice.courses[0]) {
      setSelectValue(
        byId("practice-course"),
        state.practice.courses[0].courseKey
      );

      await loadPracticeChapters(state.practice.courses[0].courseKey);
    } else {
      renderPracticeChapterPicker();
      updatePracticeStartState();
    }
  }

  async function loadPracticeChapters(courseKey) {
    const store = getStore();
    state.practice.chapters = [];
    state.practice.selectedChapterKeys = [];
    byId("practice-start").disabled = true;
    renderPracticeChapterPicker();
    if (!courseKey) {
      updatePracticeStartState();
      return;
    }
    const result = await store.getChapters(courseKey);
    if (!result.ok) {
      byId("practice-status").textContent = result.error.message;
      updatePracticeStartState();
      return;
    }
    state.practice.chapters = result.chapters || [];
    fillSelect(
      byId("practice-chapter"),
      state.practice.chapters,
      "chapterKey",
      "chapterName",
      "选择章节"
    );
    if (state.practice.chapters[0]) {
      setSelectValue(
        byId("practice-chapter"),
        state.practice.chapters[0].chapterKey
      );
    }
    renderPracticeChapterPicker();
    byId("practice-status").textContent = practiceStatusText();
    updatePracticeStartState();
  }

  function setSelectValue(select, value) {
    const options = Array.from(select.options || []);
    const selected = options.find((option) => option.value === value);
    options.forEach((option) => {
      option.selected = Boolean(selected && option === selected);
    });
    if (!selected && options[0]) options[0].selected = true;
  }

  function fillSelect(select, items, valueKey, labelKey, placeholder) {
    select.textContent = "";
    const empty = el("option", "", placeholder);
    empty.value = "";
    select.append(empty);
    items.forEach((item) => {
      const option = el(
        "option",
        "",
        `${item[labelKey] || item[valueKey] || "未命名"}${
          item.courseId ? ` · ${item.courseId}` : ""
        }`
      );
      option.value = item[valueKey] || "";
      select.append(option);
    });
  }

  async function startPractice() {
    const store = getStore();
    const scope = practiceScope();
    const courseKey = byId("practice-course").value;
    const chapterKey = byId("practice-chapter").value;
    if (
      !store ||
      !Practice ||
      (scope === "course" ? !courseKey : null) ||
      (scope === "selected" &&
        state.practice.selectedChapterKeys.length === 0) ||
      (scope === "chapter" && !chapterKey)
    ) {
      byId("practice-status").textContent =
        scope === "course"
          ? "请选择课程后再开始练习。"
          : scope === "selected"
          ? "请至少选择一个章节后再开始练习。"
          : "请选择章节后再开始练习。";
      return;
    }

    let questions = [];
    let chapterCount = 0;
    if (scope === "course") {
      const result = await store.getCourseQuestions(courseKey);
      if (!result.ok) {
        byId("practice-status").textContent = result.error.message;
        return;
      }
      questions = result.questions || [];
      chapterCount =
        result.chapterCount || state.practice.chapters.length;
    } else if (scope === "selected") {
      const result = await store.getQuestionsByChapters(
        state.practice.selectedChapterKeys
      );
      if (!result.ok) {
        byId("practice-status").textContent = result.error.message;
        return;
      }
      questions = result.questions || [];
      chapterCount = result.chapterCount;
    } else {
      const result = await store.getQuestions(chapterKey);
      if (!result.ok) {
        byId("practice-status").textContent = result.error.message;
        return;
      }
      questions = result.questions || [];
      chapterCount = 1;
    }
    if (!questions.length) {
      byId("practice-status").textContent =
        scope === "course"
          ? "当前课程没有题目。"
          : scope === "selected"
          ? "所选章节没有题目。"
          : "当前章节没有题目。";
      return;
    }
    const session = Practice.createSession(questions, {
      mode: byId("practice-mode").value
    });
    state.practice.scope = scope;
    state.practice.session = session;
    state.practice.index = 0;
    state.practice.answers = [];
    state.practice.selection = [];
    state.practice.submitted = false;
    state.practice.startedAt = Date.now();
    state.practice.chapterCount = chapterCount;
    state.practice.wrongCandidates = [];
    clearPracticeAiStatus();
    savePracticeResume();
    byId("practice-setup").hidden = true;
    byId("practice-summary").hidden = true;
    byId("practice-session").hidden = false;
    renderPractice();
  }

  function currentPracticeQuestion() {
    return state.practice.session
      ? state.practice.session.questions[state.practice.index]
      : null;
  }

  function selectedPracticeValues() {
    return Array.from(
      byId("practice-question").querySelectorAll("input")
    )
      .filter((input) => input.checked)
      .map((input) => input.value)
      .sort();
  }

  function setPracticeAiStatus(text, warning) {
    const status = byId("practice-ai-status");
    status.hidden = !text;
    status.textContent = text || "";
    status.className = warning
      ? "practice-ai-status practice-ai-status--warning"
      : "practice-ai-status";
  }

  function clearPracticeAiStatus() {
    setPracticeAiStatus("");
    const old = byId("practice-ai-prompt");
    if (old) old.remove();
  }

  async function copyTextForAi(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      // Fall through to the legacy copy path.
    }
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.left = "-9999px";
      document.body.append(textarea);
      textarea.select();
      const copied = document.execCommand && document.execCommand("copy");
      textarea.remove();
      return Boolean(copied);
    } catch (error) {
      return false;
    }
  }

  function showPracticePromptFallback(prompt) {
    const old = byId("practice-ai-prompt");
    if (old) old.remove();
    const textarea = document.createElement("textarea");
    textarea.id = "practice-ai-prompt";
    textarea.className = "practice-ai-prompt";
    textarea.readOnly = true;
    textarea.value = prompt;
    byId("practice-ai-status").insertAdjacentElement("afterend", textarea);
    textarea.focus();
    textarea.select();
  }

  async function askPracticeDeepSeek() {
    const question = currentPracticeQuestion();
    if (
      !question ||
      !Practice ||
      typeof Practice.buildDeepSeekPrompt !== "function"
    ) {
      setPracticeAiStatus("当前没有可发送的题目。", true);
      return;
    }
    const prompt = Practice.buildDeepSeekPrompt(question, {
      courseName: question.courseName,
      chapterName: question.chapterName
    });
    if (!prompt) {
      setPracticeAiStatus(
        "当前题目题干不可读，未发送。请先确认题目文字已正常显示。",
        true
      );
      return;
    }
    const copied = await copyTextForAi(prompt);
    if (chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: "https://chat.deepseek.com/" });
    } else {
      window.open(
        "https://chat.deepseek.com/",
        "_blank",
        "noopener,noreferrer"
      );
    }
    if (copied) {
      setPracticeAiStatus(
        "提示词已复制，已打开 DeepSeek。登录后按 Ctrl+V 粘贴并发送。",
        false
      );
    } else {
      setPracticeAiStatus(
        "未能自动复制提示词。请手动复制下方内容，再到 DeepSeek 发送。",
        true
      );
      showPracticePromptFallback(prompt);
    }
  }

  function getPracticeResumeStore() {
    if (!globalThis.PracticeResume) return null;
    if (!state.practice.resumeStore) {
      state.practice.resumeStore =
        globalThis.PracticeResume.createResumeStore({
          storage: chrome.storage.local,
          now: Date.now
        });
    }
    return state.practice.resumeStore;
  }

  function buildPracticeResumeSnapshot() {
    const session = state.practice.session;
    if (!session || !Array.isArray(session.questions)) return null;
    const current = session.questions[state.practice.index];
    return {
      schemaVersion: 1,
      courseKey:
        byId("practice-course").value ||
        (current && current.courseKey) ||
        null,
      courseName: (current && current.courseName) || null,
      scope: state.practice.scope || "chapter",
      chapterKey:
        (current && current.chapterKey) ||
        byId("practice-chapter").value ||
        null,
      chapterName: (current && current.chapterName) || null,
      selectedChapterKeys: state.practice.selectedChapterKeys || [],
      mode: session.mode || "sequential",
      chapterCount: state.practice.chapterCount || 0,
      questions: session.questions,
      index: state.practice.index,
      answers: state.practice.answers,
      selection: state.practice.selection,
      submitted: state.practice.submitted,
      startedAt: state.practice.startedAt
    };
  }

  async function savePracticeResume() {
    const store = getPracticeResumeStore();
    const snapshot = buildPracticeResumeSnapshot();
    if (!store || !snapshot) return;
    const result = await store.save(snapshot);
    if (result && result.ok) {
      state.practice.resume = result.snapshot;
      renderPracticeResumeBanner();
    }
  }

  function renderPracticeResumeBanner() {
    const banner = byId("practice-resume");
    const snapshot = state.practice.resume;
    if (!snapshot || state.practice.session) {
      banner.hidden = true;
      return;
    }
    const scopeLabel =
      snapshot.scope === "course"
        ? "课程合并题库"
        : snapshot.scope === "selected"
        ? "自选章节"
        : "按章节";
    byId("practice-resume-text").textContent =
      `${snapshot.courseName || "上次练习"} · ${scopeLabel} · ` +
      `已答 ${snapshot.answers.length} / ${snapshot.total} 题 · ` +
      `第 ${snapshot.index + 1} 题`;
    banner.hidden = false;
  }

  async function loadPracticeResume() {
    const store = getPracticeResumeStore();
    if (!store) {
      renderPracticeResumeBanner();
      return;
    }
    const result = await store.load();
    state.practice.resume =
      result && result.ok ? result.snapshot : null;
    renderPracticeResumeBanner();
  }

  function restorePracticeResume(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.questions)) return;
    state.practice.session = {
      mode: snapshot.mode,
      questions: snapshot.questions.slice(),
      total: snapshot.total
    };
    state.practice.index = snapshot.index;
    state.practice.answers = Array.isArray(snapshot.answers)
      ? snapshot.answers.slice()
      : [];
    state.practice.selection = Array.isArray(snapshot.selection)
      ? snapshot.selection.slice()
      : [];
    state.practice.submitted = Boolean(snapshot.submitted);
    state.practice.startedAt = snapshot.startedAt;
    state.practice.scope = snapshot.scope;
    state.practice.selectedChapterKeys = snapshot.selectedChapterKeys || [];
    state.practice.chapterCount = snapshot.chapterCount || 0;
    state.practice.resume = snapshot;
    setSelectValue(byId("practice-scope"), snapshot.scope);
    byId("practice-setup").hidden = true;
    byId("practice-summary").hidden = true;
    byId("practice-session").hidden = false;
    renderPractice();
    renderPracticeResumeBanner();
  }

  async function discardPracticeResume() {
    const store = getPracticeResumeStore();
    if (store) await store.clear();
    state.practice.resume = null;
    renderPracticeResumeBanner();
  }

  function renderPractice() {
    const question = currentPracticeQuestion();
    const session = state.practice.session;
    if (!question || !session) return;
    const index = state.practice.index;
    const answer = state.practice.answers[index];
    byId("practice-progress").textContent = `第 ${index + 1} / ${session.total} 题`;
    byId("practice-remaining").textContent =
      (state.practice.scope === "course"
        ? "合并题库 · "
        : state.practice.scope === "selected"
        ? "自选章节 · "
        : state.practice.scope === "wrong"
        ? "错题本 · "
        : "") + `剩余 ${session.total - index - 1} 题`;
    const prev = byId("practice-prev");
    if (prev) prev.disabled = index === 0;
    const next = byId("practice-next");
    if (next) {
      next.hidden = false;
      next.textContent =
        index + 1 >= session.total ? "查看总结" : "下一题";
    }
    const container = byId("practice-question");
    container.textContent = "";
    const title = el(
      "h3",
      "",
      question.stem || "（题干文字受保护或不可读）"
    );
    const options = el("div", "practice-options");
    const type =
      question.type === "multiple_choice" ? "checkbox" : "radio";
    const correctSet = answer?.correctAnswer
      ? answer.correctAnswer.split("")
      : [];
    (question.options || []).forEach((option) => {
      const label = el("label", "practice-option");
      const input = document.createElement("input");
      input.type = type;
      input.name = "library-practice";
      input.value = option.label || "";
      input.checked = state.practice.selection.includes(input.value);
      input.disabled = state.practice.submitted;
      label.classList.toggle(
        "is-selected",
        state.practice.selection.includes(input.value)
      );
      if (answer) {
        if (correctSet.includes(input.value)) {
          label.classList.add("is-correct");
        } else if (
          state.practice.selection.includes(input.value) &&
          answer.result !== "correct"
        ) {
          label.classList.add("is-wrong");
        }
      }
      input.addEventListener("change", () => {
        state.practice.selection = selectedPracticeValues();
        savePracticeResume();
        Array.from(options.children).forEach((item) => {
          item.classList.toggle(
            "is-selected",
            item.querySelector("input")?.checked
          );
        });
      });
      label.append(
        input,
        el(
          "span",
          "",
          `${option.label || ""}. ${
            option.text || (option.textStatus === "ok" ? "" : "（文字不可读）")
          }`
        )
      );
      options.append(label);
    });
    container.append(title, options);
    byId("practice-submit").hidden = state.practice.submitted;
    byId("practice-next").hidden = false;
    byId("practice-next").textContent =
      index + 1 >= session.total ? "查看总结" : "下一题";
    if (answer) renderPracticeFeedback(question, answer);
    else {
      byId("practice-feedback").hidden = true;
      byId("practice-feedback").textContent = "";
    }
    renderPracticeOverview();
  }

  function renderPracticeOverview() {
    const session = state.practice.session;
    const grid = byId("practice-overview-grid");
    if (!session || !grid) return;
    grid.textContent = "";
    let answered = 0;
    session.questions.forEach((question, index) => {
      const answer = state.practice.answers[index];
      if (answer) answered += 1;
      const button = el("button", "overview-number", String(index + 1));
      button.type = "button";
      if (index === state.practice.index) {
        button.classList.add("is-current");
      }
      if (answer) {
        if (answer.result === "correct") {
          button.classList.add("is-correct");
        } else if (answer.result === "incorrect") {
          button.classList.add("is-wrong");
        } else {
          button.classList.add("is-unknown");
        }
      } else {
        button.classList.add("is-unanswered");
      }
      button.title =
        `第 ${index + 1} 题 · ` +
        (answer
          ? answer.result === "correct"
            ? "答对"
            : answer.result === "incorrect"
            ? "答错"
            : "答案未知"
          : "未答");
      button.addEventListener("click", () => {
        loadPracticeIndex(index);
      });
      grid.append(button);
    });
    byId("practice-overview-summary").textContent =
      `已答 ${answered} / ${session.total}`;
  }

  function renderPracticeFeedback(question, answer) {
    const box = byId("practice-feedback");
    const correct = answer.correctAnswer
      ? Practice.answerText(question, answer.correctAnswer)
      : "";
    const user = Practice.answerText(question, answer.userAnswer);
    const title =
      answer.result === "correct"
        ? "回答正确。"
        : answer.result === "incorrect"
        ? "回答错误。"
        : "正确答案未公布，无法判定。";
    box.hidden = false;
    box.className =
      "feedback " +
      (answer.result === "correct"
        ? "is-correct"
        : answer.result === "incorrect"
        ? "is-wrong"
        : "");
    box.textContent =
      `${title} 你的答案：${user || "未作答"}` +
      (correct ? `；正确答案：${correct}` : "") +
      `\n${
        question.teacherAnalysis?.text || "暂无教师解析。"
      }`;
  }

  function submitPractice() {
    const question = currentPracticeQuestion();
    if (!question || state.practice.submitted) return;
    const selection = selectedPracticeValues();
    if (!selection.length) {
      const box = byId("practice-feedback");
      box.hidden = false;
      box.className = "feedback is-wrong";
      box.textContent = "请先选择答案。";
      return;
    }
    const graded = Practice.gradeAnswer(question, selection.join(""));
    state.practice.selection = selection;
    state.practice.answers[state.practice.index] = {
      ...graded,
      questionKey: question.questionKey,
      type: question.type,
      number: question.number
    };
    state.practice.submitted = true;
    savePracticeResume();
    renderPractice();
  }

  function loadPracticeIndex(index) {
    const session = state.practice.session;
    if (!session || index < 0 || index >= session.total) return;
    state.practice.index = index;
    const answer = state.practice.answers[index];
    state.practice.selection =
      answer && answer.userAnswer ? answer.userAnswer.split("") : [];
    state.practice.submitted = Boolean(answer);
    clearPracticeAiStatus();
    savePracticeResume();
    renderPractice();
  }

  function nextPractice() {
    const session = state.practice.session;
    if (!session) return;
    if (state.practice.index + 1 >= session.total) {
      finishPractice();
      return;
    }
    loadPracticeIndex(state.practice.index + 1);
  }

  function previousPractice() {
    if (!state.practice.session) return;
    loadPracticeIndex(state.practice.index - 1);
  }

  function finishPractice() {
    const session = state.practice.session;
    if (!session) return;
    const summary = Practice.buildSummary(
      state.practice.answers,
      state.practice.startedAt,
      Date.now(),
      session.total
    );
    byId("practice-session").hidden = true;
    byId("practice-summary").hidden = false;
    const grid = byId("practice-summary-text");
    grid.textContent = "";
    const items = [
      [summary.total, "总题数"],
      [summary.answered, "已答题"],
      [summary.correct, "正确"],
      [summary.incorrect, "错误"],
      [summary.unknown, "答案未知"],
      [`${summary.accuracy}%`, "正确率"],
      [`${Math.max(1, Math.round(summary.elapsedMs / 1000))} 秒`, "用时"]
    ];
    items.forEach(([value, label]) => {
      const item = el("div", "summary-item");
      const strong = document.createElement("strong");
      strong.textContent = String(value);
      item.append(strong, el("span", "", label));
      grid.append(item);
    });
    state.practice.wrongCandidates = [];
    session.questions.forEach((question, index) => {
      const answer = state.practice.answers[index];
      if (answer && answer.result === "incorrect") {
        state.practice.wrongCandidates.push({
          question,
          attempt: answer
        });
      }
    });
    renderPracticeWrongReview();
    discardPracticeResume();
    state.practice.session = null;
  }

  function renderPracticeWrongReview() {
    const section = byId("practice-wrong-section");
    const list = byId("practice-wrong-list");
    list.textContent = "";
    const candidates = state.practice.wrongCandidates || [];
    section.hidden = candidates.length === 0;
    if (!candidates.length) return;
    candidates.forEach((item, index) => {
      const label = el("label", "wrong-review__item");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = String(index);
      input.checked = true;
      label.append(
        input,
        el(
          "span",
          "",
          `${item.question.stem || "（题干不可读）"}（最近作答：${
            item.attempt.userAnswer || "未记录"
          }）`
        )
      );
      list.append(label);
    });
    byId("practice-wrong-status").textContent =
      `本次有 ${candidates.length} 道错题，可勾选后加入错题本。`;
  }

  async function addPracticeWrongToBook() {
    const store = getWrongStore();
    if (!store) {
      byId("practice-wrong-status").textContent = "错题本存储不可用。";
      return;
    }
    const selected = Array.from(
      byId("practice-wrong-list").querySelectorAll(
        "input[type=checkbox]"
      )
    )
      .filter((input) => input.checked)
      .map((input) => Number(input.value));
    const items = selected
      .map((index) => state.practice.wrongCandidates[index])
      .filter(Boolean);
    if (!items.length) {
      byId("practice-wrong-status").textContent = "请至少选择一道错题。";
      return;
    }
    const result = await store.addMany(items);
    if (!result.ok) {
      byId("practice-wrong-status").textContent =
        result.error.message;
      return;
    }
    byId("practice-wrong-status").textContent =
      `已加入错题本：新增 ${result.added}，更新 ${result.updated}。`;
    await loadWrongBook();
  }

  function exitPractice() {
    savePracticeResume();
    state.practice.session = null;
    byId("practice-session").hidden = true;
    byId("practice-summary").hidden = true;
    byId("practice-setup").hidden = false;
    clearPracticeAiStatus();
    state.practice.wrongCandidates = [];
  }

  /* ---------- 错题本 ---------- */

  function getWrongStore() {
    if (!globalThis.WrongBook) return null;
    if (!state.wrongStore) {
      state.wrongStore = globalThis.WrongBook.createWrongBookStore({
        storage: chrome.storage.local,
        now: Date.now
      });
    }
    return state.wrongStore;
  }

  function updateWrongBadge() {
    const badge = byId("wrong-badge");
    badge.hidden = state.wrong.length === 0;
    badge.textContent = String(state.wrong.length);
  }

  function renderWrongBook() {
    const list = byId("wrong-list");
    list.textContent = "";
    byId("wrong-clear").hidden = state.wrong.length === 0;
    const redo = byId("wrong-redo");
    redo.disabled = state.wrong.length === 0;
    byId("wrong-status").textContent = state.wrong.length
      ? `共 ${state.wrong.length} 道错题。`
      : "错题本为空。";
    if (!state.wrong.length) {
      list.append(el("p", "wrong-empty", "完成练习后可把错题加入这里。"));
      updateWrongBadge();
      return;
    }
    state.wrong.forEach((entry) => {
      const remove = el("button", "text-button", "移出错题本");
      remove.type = "button";
      remove.addEventListener("click", () => {
        removeWrongEntry(entry.id).catch((error) =>
          setWrongStatus(error.message, true)
        );
      });
      const card = renderQuestionCard(entry.question, {
        actions: remove
      });
      const meta = el(
        "p",
        "wrong-entry-meta",
        `课程：${entry.courseName || "未知"} · 章节：${
          entry.chapterName || "未知"
        } · 错误次数：${entry.wrongCount} · 最近作答：${
          entry.lastUserAnswer || "未记录"
        }`
      );
      card.append(meta);
      list.append(card);
    });
    updateWrongBadge();
  }

  function startWrongBookPractice() {
    if (!state.wrong.length || !Practice) return;
    const questions = state.wrong
      .map((entry) => entry.question)
      .filter(Boolean);
    if (!questions.length) {
      setWrongStatus("错题本中没有可重做的题目。", true);
      return;
    }
    const session = Practice.createSession(questions, {
      mode: byId("wrong-mode").value
    });
    state.practice.session = session;
    state.practice.scope = "wrong";
    state.practice.scopeLabel = "错题本";
    state.practice.index = 0;
    state.practice.answers = [];
    state.practice.selection = [];
    state.practice.submitted = false;
    state.practice.startedAt = Date.now();
    state.practice.chapterCount = 1;
    state.practice.wrongCandidates = [];
    clearPracticeAiStatus();
    switchView("practice");
    byId("practice-setup").hidden = true;
    byId("practice-summary").hidden = true;
    byId("practice-session").hidden = false;
    renderPractice();
    savePracticeResume();
  }

  function setWrongStatus(text, warning) {
    const status = byId("wrong-status");
    status.textContent = text || "";
    status.className = warning ? "hint library-warning" : "hint";
  }

  async function loadWrongBook() {
    const store = getWrongStore();
    if (!store) {
      renderWrongBook();
      return;
    }
    const result = await store.list();
    state.wrong = result.ok ? result.entries : [];
    renderWrongBook();
  }

  async function removeWrongEntry(id) {
    const store = getWrongStore();
    if (!store) return;
    const result = await store.remove(id);
    if (!result.ok) {
      setWrongStatus(result.error.message, true);
      return;
    }
    state.wrong = result.entries;
    renderWrongBook();
  }

  async function clearWrongBook() {
    const store = getWrongStore();
    if (!store) return;
    if (!window.confirm("确定清空错题本？此操作只删除错题记录，不删除题库题目。")) {
      return;
    }
    const result = await store.clear();
    if (!result.ok) {
      setWrongStatus(result.error.message, true);
      return;
    }
    state.wrong = [];
    renderWrongBook();
  }

  /* ---------- pending ---------- */


  async function loadPending() {
    const store = getStore();
    if (!store) return;
    const result = await store.getPendingQuestions();
    if (!result.ok) {
      byId("pending-list").textContent = result.error.message;
      return;
    }
    state.pending = result.questions || [];
    byId("pending-badge").hidden = state.pending.length === 0;
    byId("pending-badge").textContent = String(state.pending.length);
    const courses = state.courses.length
      ? state.courses
      : (await store.getCourses()).courses || [];
    state.courses = courses;
    fillSelect(
      byId("pending-course"),
      courses,
      "courseKey",
      "courseName",
      "选择课程"
    );
    if (courses[0]) {
      setSelectValue(byId("pending-course"), courses[0].courseKey);
      await loadPendingTargetChapters(courses[0].courseKey);
    }
    renderPending();
  }

  async function loadPendingTargetChapters(courseKey) {
    const store = getStore();
    const result = await store.getChapters(courseKey);
    state.pendingTargetChapters = result.ok ? result.chapters || [] : [];
    fillSelect(
      byId("pending-chapter"),
      state.pendingTargetChapters,
      "chapterKey",
      "chapterName",
      "选择章节"
    );
  }

  function renderPending() {
    const list = byId("pending-list");
    list.textContent = "";
    if (!state.pending.length) {
      list.append(el("p", "empty", "没有待确认题目。"));
      return;
    }
    state.pending.forEach((question) => {
      const card = el("article", "pending-card");
      const head = el("div", "pending-card__head");
      head.append(
        el("span", "badge", typeLabel(question.type)),
        el("span", "badge badge--warn", "待确认")
      );
      const title = el("h3", "", question.stem || "（题干不可读）");
      const meta = el(
        "p",
        "",
        `课程：${question.courseName || "未知"} · 原章节：${
          question.chapterName || "未知"
        } · ${question.chapterId || "无章节 ID"}`
      );
      const reason = el("p", "", pendingReason(question));
      const button = el("button", "secondary-button", "确认到所选章节");
      button.type = "button";
      button.addEventListener("click", () => confirmPending(question));
      card.append(head, title, meta, reason, button);
      list.append(card);
    });
  }

  function pendingReason(question) {
    return question.chapterLinkStatus === "cross_frame"
      ? "跨 frame，目录与题目 frame 未证明一致。"
      : `关联状态：${question.chapterLinkStatus || "未知"}`;
  }

  async function confirmPending(question) {
    const store = getStore();
    const courseKey = byId("pending-course").value;
    const chapterKey = byId("pending-chapter").value;
    const course = state.courses.find((item) => item.courseKey === courseKey);
    const chapter = state.pendingTargetChapters.find(
      (item) => item.chapterKey === chapterKey
    );
    if (!course || !chapter || !chapter.chapterId || chapter.chapterIdStatus !== "stable") {
      toast("目标章节没有稳定 chapterId，不能确认。", true);
      return;
    }
    if (!window.confirm("确认把该题归入所选正式章节？")) return;
    const observation = question.importObservation || {};
    const correct = question.correctAnswer || {};
    const raw = {
      type: question.type,
      number: question.number,
      course: course.courseName,
      chapter: chapter.chapterName,
      parentChapterName: chapter.parentChapterName || null,
      stem: question.stem,
      stemTextStatus: question.stemTextStatus,
      options: question.options,
      optionCount: question.options?.length || 0,
      textStatus: question.textStatus,
      textMessage: question.textMessage,
      chapterId: chapter.chapterId,
      chapterIdSource: "manual",
      chapterIdStatus: "stable",
      chapterFrameId: question.chapterFrameId,
      chapterFrameStatus: question.chapterFrameStatus || "missing",
      frameId: question.frameId,
      chapterLinkStatus: "direct",
      sourceUrl: question.source?.path
        ? `https://manual.invalid${question.source.path}`
        : null,
      sourceTitle: question.source?.title || null,
      media: question.media || [],
      answer: {
        user: observation.userAnswer,
        userText: observation.userText,
        correct: correct.value,
        correctText: correct.text,
        result: observation.result,
        score: observation.score,
        correctStatus: correct.status || observation.correctStatus
      }
    };
    const saveContext = {
      courseId: course.courseId,
      classId: course.classId,
      cpi: course.cpi,
      pageType: "manual_confirmation",
      now: Date.now()
    };
    const items = [{ question: raw, context: saveContext }];
    let itemsToSave = items;
    let duplicateDeletes = [];
    const duplicateResult = await store.findDuplicateGroups(items);
    if (!duplicateResult.ok) {
      toast(
        `${duplicateResult.error?.code || "DUPLICATE_CHECK_FAILED"}：${
          duplicateResult.error?.message || "重复题检查失败"
        }`,
        true
      );
      return;
    }
    if (duplicateResult.groups.length > 0) {
      if (!globalThis.DuplicateReview) {
        toast("重复题选择弹窗未加载。", true);
        return;
      }
      const decisions = await globalThis.DuplicateReview.open(
        duplicateResult.groups
      );
      if (!decisions) {
        toast("已取消确认。", true);
        return;
      }
      const decisionPlan = globalThis.DuplicateReview.apply(
        items,
        duplicateResult.groups,
        decisions
      );
      itemsToSave = decisionPlan.items;
      duplicateDeletes = decisionPlan.deletes;
    }
    if (itemsToSave.length === 0) {
      await store.deletePendingQuestion(
        question.questionKey,
        question.chapterKey
      );
      toast("已保留原题，未保存新题。");
      await loadPending();
      await refreshLibrary();
      return;
    }
    const saved = await store.saveOfficialBatch(itemsToSave);
    if (!saved.ok) {
      toast(
        `${saved.error.code}：${saved.error.message}；原记录保留。`,
        true
      );
      return;
    }
    let replacedCount = 0;
    if (duplicateDeletes.length > 0) {
      const deleted = await store.deleteQuestions(duplicateDeletes);
      if (deleted.ok) replacedCount = deleted.removed || 0;
    }
    const removed = await store.deletePendingQuestion(
      question.questionKey,
      question.chapterKey
    );
    const savedQuestion = itemsToSave[0].question;
    const added = saved.added || 0;
    const updated = saved.updated || 0;
    toast(
      (removed.ok ? "已正式入库。" : "已入库，但 pending 未删除。") +
        (added + updated ? ` 新增/更新 ${added + updated} 道。` : "") +
        (replacedCount ? ` 替换删除原题 ${replacedCount} 道。` : ""),
      !removed.ok
    );
    await loadPending();
    await refreshLibrary();
    return savedQuestion;
  }

  /* ---------- backup ---------- */

  async function exportJson() {
    const store = getStore();
    const result = await store.exportData();
    if (!result.ok) {
      byId("backup-status").textContent = `${result.error.code}：${result.error.message}`;
      return;
    }
    const blob = new Blob([JSON.stringify(result.backup, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `chaoxing-question-bank-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    byId("backup-status").textContent = "已导出题库 JSON。";
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("读取失败"));
      reader.readAsText(file);
    });
  }

  async function previewImport(file) {
    if (!file) return;
    try {
      const backup = JSON.parse(await readFile(file));
      if (
        !backup ||
        backup.schemaVersion !== 1 ||
        !Array.isArray(backup.official) ||
        !Array.isArray(backup.pending)
      ) {
        throw new Error("备份格式无效。");
      }
      state.backup = backup;
      byId("backup-preview").hidden = false;
      byId("backup-preview").textContent =
        `正式章节：${backup.official.length}\n` +
        `待确认章节：${backup.pending.length}\n` +
        "导入会再次校验身份；浏览器存储无事务保证。";
      byId("import-confirm").hidden = false;
      byId("backup-status").textContent = "";
    } catch (error) {
      state.backup = null;
      byId("backup-preview").hidden = true;
      byId("import-confirm").hidden = true;
      byId("backup-status").textContent = `文件无效：${error.message}`;
    }
  }

  async function importJson() {
    const store = getStore();
    if (!store || !state.backup) return;
    if (
      !window.confirm(
        "导入前建议先导出当前题库。存储无事务保证，失败可能留下部分数据。继续？"
      )
    ) {
      return;
    }
    const result = await store.importData(state.backup);
    if (!result.ok) {
      const error = result.error || {};
      byId("backup-status").textContent =
        `${error.code || "IMPORT_FAILED"}：${error.message || "导入失败"}` +
        (error.partial
          ? `；partial=${error.partial}，rollbackAttempted=${error.rollbackAttempted}，rollbackSucceeded=${error.rollbackSucceeded}`
          : "");
      return;
    }
    byId("backup-status").textContent = "备份导入成功。";
    state.backup = null;
    byId("backup-preview").hidden = true;
    byId("import-confirm").hidden = true;
    await refreshLibrary();
    await loadPending();
  }

  function bind() {
    document.querySelectorAll(".nav-button").forEach((button) => {
      button.addEventListener("click", () => switchView(button.dataset.view));
    });
    byId("refresh-library").addEventListener("click", refreshLibrary);
    byId("import-word").addEventListener("click", () => {
      byId("word-file").click();
    });
    byId("dedupe-library").addEventListener("click", () => {
      dedupeLibrary();
    });
    byId("word-file").addEventListener("change", () => {
      const file = byId("word-file").files?.[0];
      if (file) importWordFile(file);
    });
    byId("rebuild-index").addEventListener("click", rebuildIndex);
    byId("question-search").addEventListener("input", scheduleSearchRender);
    byId("type-filter").addEventListener("change", () => {
      state.questionPage = 1;
      renderQuestions();
    });
    byId("question-prev").addEventListener("click", () => {
      state.questionPage = Math.max(1, state.questionPage - 1);
      renderQuestions();
    });
    byId("question-next").addEventListener("click", () => {
      state.questionPage += 1;
      renderQuestions();
    });
    byId("practice-course").addEventListener("change", () =>
      loadPracticeChapters(byId("practice-course").value)
    );
    byId("practice-scope").addEventListener("change", () => {
      state.practice.scope = practiceScope();
      updatePracticeScopeUi();
      if (state.practice.scope === "selected") {
        renderPracticeChapterPicker();
      }
      byId("practice-status").textContent = practiceStatusText();
      updatePracticeStartState();
    });
    byId("practice-chapter").addEventListener("change", () => {
      updatePracticeStartState();
    });
    byId("practice-start").addEventListener("click", startPractice);
    byId("practice-submit").addEventListener("click", submitPractice);
    byId("practice-prev").addEventListener("click", previousPractice);
    byId("practice-next").addEventListener("click", nextPractice);
    byId("practice-add-wrong").addEventListener("click", () => {
      addPracticeWrongToBook().catch((error) => {
        byId("practice-wrong-status").textContent = error.message;
      });
    });
    byId("practice-open-wrong").addEventListener("click", () => {
      switchView("wrong");
    });
    byId("wrong-clear").addEventListener("click", () => {
      clearWrongBook().catch((error) => setWrongStatus(error.message, true));
    });
    byId("wrong-redo").addEventListener("click", startWrongBookPractice);
    byId("practice-ask-ai").addEventListener("click", () => {
      askPracticeDeepSeek().catch((error) =>
        setPracticeAiStatus(error.message, true)
      );
    });
    byId("practice-resume-continue").addEventListener("click", () => {
      if (state.practice.resume) {
        restorePracticeResume(state.practice.resume);
      }
    });
    byId("practice-resume-discard").addEventListener("click", () => {
      discardPracticeResume().catch((error) =>
        setPracticeAiStatus(error.message, true)
      );
    });
    byId("practice-quit").addEventListener("click", exitPractice);
    byId("practice-restart").addEventListener("click", () => {
      byId("practice-summary").hidden = true;
      byId("practice-setup").hidden = false;
      startPractice();
    });
    byId("practice-back").addEventListener("click", () => {
      exitPractice();
      switchView("questions");
    });
    byId("pending-refresh").addEventListener("click", loadPending);
    byId("pending-course").addEventListener("change", () =>
      loadPendingTargetChapters(byId("pending-course").value)
    );
    byId("export-json").addEventListener("click", exportJson);
    byId("import-file").addEventListener("change", (event) =>
      previewImport(event.target.files?.[0])
    );
    byId("import-confirm").addEventListener("click", importJson);
  }

  async function init() {
    bind();
    await refreshLibrary();
    await loadPending();
    await loadWrongBook();
    await loadPracticeResume();
    if (location.hash === "#wrong") {
      switchView("wrong");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    init().catch((error) => {
      setStatus(`初始化失败：${error.message}`);
      toast(error.message, true);
    });
  });
})();
