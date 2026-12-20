"use strict";

const assert = require("node:assert");
const path = require("node:path");
const { parseHTML } = require("linkedom");
const DuplicateReview = require(path.join(
  __dirname,
  "..",
  "popup",
  "duplicate-review.js"
));

const items = [{ id: 0 }, { id: 1 }, { id: 2 }];
const groups = [
  {
    id: "g1",
    existing: [{ chapterKey: "a", questionKey: "q1" }],
    incoming: [
      { index: 0, chapterKey: "b", questionKey: "q2" }
    ]
  },
  {
    id: "g2",
    existing: [{ chapterKey: "c", questionKey: "q3" }],
    incoming: [
      { index: 1, chapterKey: "d", questionKey: "q4" }
    ]
  },
  {
    id: "g3",
    existing: [],
    incoming: [
      { index: 2, chapterKey: "e", questionKey: "q5" }
    ]
  }
];

const result = DuplicateReview.apply(items, groups, {
  g1: "keep-existing",
  g2: "replace",
  g3: "keep-both"
});
assert.deepStrictEqual(result.items.map((item) => item.id), [1, 2]);
assert.deepStrictEqual(result.deletes, [
  { chapterKey: "c", questionKey: "q3" }
]);

const bulk = DuplicateReview.apply(
  [
    { id: 0 },
    { id: 1 },
    { id: 2 }
  ],
  [
    {
      id: "multi",
      existing: [],
      incoming: [
        { index: 0, chapterKey: "a", questionKey: "qa" },
        { index: 1, chapterKey: "b", questionKey: "qb" }
      ]
    },
    {
      id: "keep",
      existing: [{ chapterKey: "c", questionKey: "qc" }],
      incoming: [{ index: 2, chapterKey: "d", questionKey: "qd" }]
    }
  ],
  { multi: "replace", keep: "keep-existing" }
);
assert.deepStrictEqual(bulk.items.map((item) => item.id), [0]);
assert.deepStrictEqual(bulk.deletes, []);

(async () => {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  globalThis.document = document;
  const pending = DuplicateReview.open([
    {
      id: "dialog-group",
      stem: "弹窗重复题",
      existing: [
        { chapterKey: "a", chapterName: "旧章节", questionKey: "q1" }
      ],
      incoming: [
        {
          index: 0,
          chapterKey: "b",
          chapterName: "新章节",
          questionKey: "q2"
        }
      ]
    }
  ]);
  const overlay = document.querySelector(".duplicate-overlay");
  assert.ok(overlay);
  const select = overlay.querySelector(".duplicate-group__select");
  assert.ok(select);
  Array.from(select.options).forEach((option) => {
    option.selected = option.value === "replace";
  });
  const buttons = Array.from(overlay.querySelectorAll("button"));
  buttons
    .find((button) => button.textContent.includes("确认"))
    .click();
  const decisions = await pending;
  assert.ok(decisions);
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(decisions, "dialog-group"),
    true
  );
  assert.strictEqual(document.querySelector(".duplicate-overlay"), null);
  console.log("重复题选择弹窗交互测试通过");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
