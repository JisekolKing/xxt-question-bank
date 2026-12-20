"use strict";

/**
 * 保存前重复题选择弹窗。
 *
 * 只负责让用户选择处理方式，不直接写存储：
 *   keep-existing  保留原题，不保存新题
 *   replace        用新题替换原题；新题有多道时只保留第一道
 *   keep-both      保留原题和新题
 */

(function (root, factory) {
  const api = factory();
  root.DuplicateReview = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function text(value) {
    return String(value == null ? "" : value);
  }

  function defaultChoice(group) {
    return group.existing.length > 0 ? "keep-existing" : "replace";
  }

  function optionsFor(group) {
    const options = [];
    if (group.existing.length > 0) {
      options.push(["keep-existing", "保留原题（不保存这道新题）"]);
      options.push([
        "replace",
        group.incoming.length > 1
          ? "用第一道新题替换原题"
          : "用新题替换原题"
      ]);
      options.push(["keep-both", "两道都保留"]);
    } else {
      options.push([
        "replace",
        group.incoming.length > 1
          ? "只保留第一道新题"
          : "保留新题"
      ]);
      options.push(["keep-both", "保留全部新题"]);
    }
    return options;
  }

  function open(groups) {
    const list = Array.isArray(groups) ? groups : [];
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "duplicate-overlay";

      const dialog = document.createElement("section");
      dialog.className = "duplicate-dialog";
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");

      const title = document.createElement("h3");
      title.textContent = `检测到 ${list.length} 组重复题目`;
      const hint = document.createElement("p");
      hint.className = "duplicate-dialog__hint";
      hint.textContent =
        "请选择每组重复题的处理方式。只有选择“用新题替换原题”时才会删除原题。";

      const body = document.createElement("div");
      body.className = "duplicate-dialog__body";
      const selects = new Map();

      list.forEach((group, groupIndex) => {
        const card = document.createElement("article");
        card.className = "duplicate-group";

        const heading = document.createElement("p");
        heading.className = "duplicate-group__stem";
        heading.textContent = `${groupIndex + 1}. ${
          text(group.stem).slice(0, 120) || "（题干不可读）"
        }`;

        const meta = document.createElement("p");
        meta.className = "duplicate-group__meta";
        const existingChapters = Array.from(
          new Set(group.existing.map((item) => item.chapterName || "未知章节"))
        );
        const incomingChapters = Array.from(
          new Set(group.incoming.map((item) => item.chapterName || "未知章节"))
        );
        meta.textContent = group.existing.length
          ? `原题：${existingChapters.join("、")}；新题：${incomingChapters.join(
              "、"
            )}（${group.incoming.length} 道）`
          : `新题库内重复：${incomingChapters.join("、")}（${
              group.incoming.length
            } 道）`;

        const select = document.createElement("select");
        select.className = "duplicate-group__select";
        select.dataset.groupId = group.id;
        optionsFor(group).forEach(([value, label]) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          if (value === defaultChoice(group)) option.selected = true;
          select.append(option);
        });
        selects.set(group.id, select);

        card.append(heading, meta, select);
        body.append(card);
      });

      const actions = document.createElement("div");
      actions.className = "duplicate-dialog__actions";
      const globalActions = document.createElement("div");
      globalActions.className = "duplicate-dialog__bulk";
      [
        ["keep-existing", "全部保留原题"],
        ["replace", "全部用新题替换"],
        ["keep-both", "全部保留"]
      ].forEach(([value, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "duplicate-dialog__button";
        button.textContent = label;
        button.addEventListener("click", () => {
          selects.forEach((select, id) => {
            const group = list.find((item) => item.id === id);
            const allowed = Array.from(select.options).map(
              (option) => option.value
            );
            let next = value;
            if (!allowed.includes(next)) {
              next = group && group.existing.length
                ? "keep-existing"
                : "replace";
            }
            select.value = next;
          });
        });
        globalActions.append(button);
      });

      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "duplicate-dialog__button";
      cancel.textContent = "取消保存";
      cancel.addEventListener("click", () => finish(null));

      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className =
        "duplicate-dialog__button duplicate-dialog__button--primary";
      confirm.textContent = "确认并继续保存";
      confirm.addEventListener("click", () => {
        const decisions = {};
        selects.forEach((select, id) => {
          decisions[id] = select.value;
        });
        finish(decisions);
      });

      actions.append(globalActions, cancel, confirm);
      dialog.append(title, hint, body, actions);
      overlay.append(dialog);

      let settled = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        overlay.remove();
        resolve(value);
      }

      overlay.addEventListener("click", (event) => {
        if (event.target === overlay) finish(null);
      });

      document.body.append(overlay);
      const firstSelect = selects.values().next().value;
      if (firstSelect && typeof firstSelect.focus === "function") {
        firstSelect.focus();
      }
    });
  }

  function apply(items, groups, decisions) {
    const source = Array.isArray(items) ? items : [];
    const list = Array.isArray(groups) ? groups : [];
    const chosen = decisions || {};
    const skip = new Set();
    const deletes = [];

    for (const group of list) {
      const choice = chosen[group.id] || defaultChoice(group);
      if (choice === "keep-existing") {
        for (const incoming of group.incoming) skip.add(incoming.index);
        continue;
      }
      if (choice !== "replace") continue;
      for (const extra of group.incoming.slice(1)) skip.add(extra.index);
      const kept = group.incoming.slice(0, 1);
      for (const existing of group.existing) {
        const sameTarget = kept.some(
          (incoming) =>
            incoming.chapterKey === existing.chapterKey &&
            incoming.questionKey === existing.questionKey
        );
        if (!sameTarget) deletes.push(existing);
      }
    }

    return {
      items: source.filter((_, index) => !skip.has(index)),
      deletes
    };
  }

  return { open, apply, defaultChoice };
});
