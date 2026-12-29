"use strict";

/**
 * Word 题库导入。
 *
 * 支持：
 * - .docx 解压并读取 word/document.xml；
 * - 普通题目：题干 + A-E 选项 + 【答案】；
 * - 共用备选答案：一组选项后跟多道带行内答案的小题；
 * - 按“一、绪论（8 题）”等标题自动分章。
 *
 * 题库名称使用 Word 文件名（去掉 .docx）。
 */

(function (root, factory) {
  const api = factory();
  root.WordBank = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SECTION_RE =
    /^([一二三四五六七八九十百]+)\s*[、.．]\s*(.+?)\s*$/;
  const CHAPTER_RE = /^第\s*[一二三四五六七八九十百0-9]+\s*(?:章|部分|篇|节)\s*(.*)$/;
  const QUESTION_RE = /^(\d+)\s*[．.、）)]\s*(.*)$/;
  const TAGGED_QUESTION_RE =
    /^(\d{1,4})\s*[．.、]?\s*【([A-Za-z][0-9]?)】\s*(.*)$/;
  const OPTION_RE = /^([A-Ha-h])\s*[．.、:：]\s*(.*)$/;
  const SHARED_HEADER_RE = /^共用备选答案\s*[:：]?\s*$/;
  const TOPIC_RE = /^(专题\s*\d+[\s\u3000]+.+?)\s*$/;
  const TYPE_SUBHEADING_RE = /^A[1-4]\s*型题\s*[｜|]/;
  const ANSWER_MARKER_RE =
    /(?:【\s*(?:正确|参考)?答案\s*】|(?:正确|参考)?答案\s*[:：])\s*/;
  const LEADING_ANSWER_RE =
    /^([A-Ha-h](?:\s*[,，、]?\s*[A-Ha-h])*)/;
  const EXPLANATION_ANSWER_RE =
    /^(\d{1,4})\s*【([A-Za-z][0-9]?)】\s*答案\s*([A-Ha-h])\s*(.*)$/;

  function clean(value) {
    return String(value == null ? "" : value)
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function courseNameFromFile(filename) {
    return clean(String(filename || "").replace(/\.docx?\s*$/i, "")) || "Word 题库";
  }

  function normalizeAnswer(value) {
    return Array.from(
      new Set(
        String(value || "")
          .toUpperCase()
          .match(/[A-H]/g) || []
      )
    ).sort();
  }

  function sectionName(value) {
    let name = clean(value);
    name = name
      .replace(
        /[\s\u3000]*[（(]\s*(?:共\s*)?\d+\s*(?:道)?\s*题\s*[）)]\s*$/g,
        ""
      )
      .trim();
    const parts = name
      .split(/\s*[｜|]\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      name = parts[0];
    }
    return name.replace(/[\s:：]+$/g, "").trim() || clean(value);
  }

  function sectionNameFromLine(line) {
    const topic = line.match(TOPIC_RE);
    if (topic) {
      return clean(topic[1]);
    }
    const numbered = line.match(SECTION_RE);
    if (numbered) {
      return sectionName(numbered[2]);
    }
    const chapter = line.match(CHAPTER_RE);
    if (chapter) {
      return sectionName(chapter[1] || line);
    }
    return "";
  }

  function parseAnswerTail(content) {
    const raw = clean(content);
    const letters = raw.match(LEADING_ANSWER_RE);
    if (!letters) {
      return { letters: [], text: raw };
    }
    return {
      letters: normalizeAnswer(letters[1]),
      text: clean(raw.slice(letters[1].length))
    };
  }

  function extractAnswerLine(line) {
    const marker = line.match(ANSWER_MARKER_RE);
    if (!marker || marker.index !== 0) {
      return null;
    }
    const parsed = parseAnswerTail(line.slice(marker[0].length));
    return {
      letters: parsed.letters,
      text: parsed.text
    };
  }

  function extractInlineAnswer(line) {
    const marker = line.match(ANSWER_MARKER_RE);
    if (!marker) {
      return null;
    }
    const before = line.slice(0, marker.index).replace(/[\s\u3000]+$/g, "").trim();
    const parsed = parseAnswerTail(line.slice(marker.index + marker[0].length));
    if (!before || !parsed.letters.length) {
      return null;
    }
    return {
      stem: before,
      letters: parsed.letters,
      text: parsed.text
    };
  }

  function extractExplanationMap(lines) {
    const result = new Map();
    const start = lines.findIndex((line) =>
      /^第[三3]部分\s*[｜|]?\s*逐题解析/.test(line)
    );
    if (start < 0) {
      return result;
    }

    // 答案速查表：表格单元格在扁平文本中逐行出现，常见为“题号/答案”交替。
    // 逐题解析中的答案更完整；这里仅作为解析缺失时的兜底。
    const keyStart = lines.findIndex((line) =>
      /^第[二2]部分\s*[｜|]?\s*答案速查/.test(line)
    );
    if (keyStart >= 0 && keyStart < start) {
      for (let i = keyStart + 1; i < start; i += 1) {
        const numberMatch = lines[i].match(/^\d{1,4}$/);
        if (!numberMatch) continue;
        for (let j = i + 1; j < Math.min(start, i + 4); j += 1) {
          if (/^[A-H]$/i.test(lines[j])) {
            result.set(Number(numberMatch[1]), {
              letters: normalizeAnswer(lines[j]),
              analysis: "",
              analysisLines: []
            });
            break;
          }
          if (/^\d{1,4}$/.test(lines[j])) break;
        }
      }
    }

    const appendix = lines.findIndex(
      (line, index) => index > start && /^附录\s*[｜|]/.test(line)
    );
    const end = appendix >= 0 ? appendix : lines.length;
    let current = null;
    for (let i = start + 1; i < end; i += 1) {
      const line = lines[i];
      const answer = line.match(EXPLANATION_ANSWER_RE);
      if (answer) {
        const number = Number(answer[1]);
        const info = result.get(number) || {
          letters: [],
          analysis: "",
          analysisLines: []
        };
        info.letters = normalizeAnswer(answer[3]);
        info.answerText = clean(answer[4]);
        if (!Array.isArray(info.analysisLines)) info.analysisLines = [];
        result.set(number, info);
        current = info;
        continue;
      }
      if (TOPIC_RE.test(line)) {
        current = null;
        continue;
      }
      if (current) {
        const text = line.replace(/^解析\s*[:：]?\s*/, "").trim();
        if (text) current.analysisLines.push(text);
      }
    }
    for (const info of result.values()) {
      info.analysis = clean((info.analysisLines || []).join(" "));
      delete info.analysisLines;
    }
    return result;
  }

  function decodeXml(text) {
    return String(text || "")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
        String.fromCodePoint(parseInt(hex, 16))
      )
      .replace(/&#(\d+);/g, (_, dec) =>
        String.fromCodePoint(parseInt(dec, 10))
      )
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");
  }

  function extractDocumentText(xml) {
    return decodeXml(
      String(xml || "")
        .replace(/<w:tab[^>]*\/>/g, "\t")
        .replace(/<w:br[^>]*\/>/g, "\n")
        .replace(/<\/w:p>/g, "\n")
        .replace(/<\/w:tr>/g, "\n")
        .replace(/<\/w:tc>/g, "\t")
        .replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, "")
        .replace(/<[^>]+>/g, "")
    )
      .replace(/\r\n?/g, "\n")
      .replace(/\u00a0/g, " ");
  }

  function parseText(text, filename) {
    const courseName = courseNameFromFile(filename);
    const lines = String(text || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.replace(/\u00a0/g, " ").trim())
      .filter((line) => line.length > 0);
    const chapters = [];
    const warnings = [];
    let currentChapter = null;
    let currentQuestion = null;
    let sharedOptions = [];
    let collectingShared = false;
    const explanationMap = extractExplanationMap(lines);
    const answerKeyIndex = lines.findIndex((line) =>
      /^第[二2]部分\s*[｜|]?\s*答案速查/.test(line)
    );
    const questionLimit =
      explanationMap.size > 0 && answerKeyIndex >= 0
        ? answerKeyIndex
        : lines.length;

    function ensureChapter(name) {
      let chapter = chapters.find((item) => item.name === name);
      if (!chapter) {
        chapter = { name, questions: [] };
        chapters.push(chapter);
      }
      return chapter;
    }

    function finishQuestion() {
      if (!currentQuestion) return;
      const question = currentQuestion;
      currentQuestion = null;
      if (!currentChapter) return;
      const options = question.options.length
        ? question.options
        : question.sharedOptions;
      if (!options || options.length < 2) {
        warnings.push({
          line: question.line,
          reason: "选项不足",
          stem: question.stem.slice(0, 60)
        });
        return;
      }
      const explanation = explanationMap.get(question.number);
      const answerLetters = question.answer.length
        ? question.answer
        : explanation && explanation.letters
        ? explanation.letters
        : [];
      if (!answerLetters.length) {
        warnings.push({
          line: question.line,
          reason: "缺少答案",
          stem: question.stem.slice(0, 60)
        });
        return;
      }
      const correctText = options
        .filter((option) => answerLetters.includes(option.label.toUpperCase()))
        .map((option) => clean(option.text))
        .filter(Boolean)
        .join("；");
      const type =
        answerLetters.length > 1 ? "multiple_choice" : "single_choice";
      const parsedQuestion = {
        type,
        number: question.number,
        stem: clean(question.stem),
        options: options.map((option) => ({
          label: option.label.toUpperCase(),
          text: clean(option.text),
          textStatus: "ok"
        })),
        answer: {
          correct: answerLetters.join(""),
          correctText: correctText || null,
          correctStatus: "visible",
          result: "unknown"
        },
        sourceTitle: courseName
      };
      if (question.originalType) {
        parsedQuestion.originalType = question.originalType;
      }
      const analysis =
        (explanation && explanation.analysis) ||
        question.analysis ||
        "";
      if (analysis) {
        parsedQuestion.analysis = analysis;
      }
      currentChapter.questions.push(parsedQuestion);
    }

    function startQuestion(number, stem, line) {
      finishQuestion();
      currentQuestion = {
        number,
        stem,
        line,
        options: [],
        sharedOptions: [],
        answer: [],
        analysis: "",
        originalType: ""
      };
    }

    function addQuestionWithShared(number, stem, answer, line) {
      finishQuestion();
      if (!currentChapter) return;
      const options = sharedOptions.map((option) => ({ ...option }));
      if (!options.length) {
        warnings.push({
          line,
          reason: "共用选项缺失",
          stem: clean(stem).slice(0, 60)
        });
        return;
      }
      const letters = normalizeAnswer(answer);
      if (!letters.length) {
        warnings.push({
          line,
          reason: "缺少答案",
          stem: clean(stem).slice(0, 60)
        });
        return;
      }
      const correctText = options
        .filter((option) => letters.includes(option.label.toUpperCase()))
        .map((option) => clean(option.text))
        .filter(Boolean)
        .join("；");
      currentChapter.questions.push({
        type: letters.length > 1 ? "multiple_choice" : "single_choice",
        number,
        stem: clean(stem),
        options: options.map((option) => ({
          label: option.label,
          text: clean(option.text),
          textStatus: "ok"
        })),
        answer: {
          correct: letters.join(""),
          correctText: correctText || null,
          correctStatus: "visible",
          result: "unknown"
        },
        sourceTitle: courseName
      });
    }

    for (let lineIndex = 0; lineIndex < questionLimit; lineIndex += 1) {
      const line = lines[lineIndex];
      if (TYPE_SUBHEADING_RE.test(line)) {
        finishQuestion();
        sharedOptions = [];
        collectingShared = false;
        continue;
      }
      const chapterName = sectionNameFromLine(line);
      if (
        chapterName &&
        !QUESTION_RE.test(line) &&
        !TAGGED_QUESTION_RE.test(line)
      ) {
        finishQuestion();
        currentChapter = ensureChapter(chapterName);
        sharedOptions = [];
        collectingShared = false;
        continue;
      }

      if (SHARED_HEADER_RE.test(line)) {
        // 有的题库把“共用备选答案：”放在每道 B1 题的题干后面；
        // 此时它只是当前题的选项标签，不应另起一个共用选项组。
        if (currentQuestion && !currentQuestion.options.length) {
          collectingShared = false;
          continue;
        }
        finishQuestion();
        sharedOptions = [];
        collectingShared = true;
        continue;
      }

      if (collectingShared) {
        const option = line.match(OPTION_RE);
        if (option) {
          sharedOptions.push({
            label: option[1].toUpperCase(),
            text: option[2]
          });
          continue;
        }
      }

      const answer = extractAnswerLine(line);
      if (answer) {
        if (currentQuestion) {
          currentQuestion.answer = answer.letters;
          finishQuestion();
        }
        collectingShared = false;
        continue;
      }

      const question = line.match(QUESTION_RE);
      const tagged = question ? null : line.match(TAGGED_QUESTION_RE);
      if (question || tagged) {
        const number = Number(question ? question[1] : tagged[1]);
        const body = question ? question[2] : tagged[3];
        const originalType = tagged ? tagged[2].toUpperCase() : "";
        const inline = extractInlineAnswer(body);
        if (inline && sharedOptions.length) {
          addQuestionWithShared(
            number,
            inline.stem,
            inline.letters.join(""),
            lineIndex + 1
          );
          collectingShared = false;
          continue;
        }
        if (inline) {
          startQuestion(number, inline.stem, lineIndex + 1);
          if (currentQuestion) {
            currentQuestion.answer = inline.letters;
            if (originalType) currentQuestion.originalType = originalType;
          }
          collectingShared = false;
          sharedOptions = [];
          continue;
        }
        startQuestion(number, body, lineIndex + 1);
        if (currentQuestion && originalType) {
          currentQuestion.originalType = originalType;
        }
        collectingShared = false;
        sharedOptions = [];
        continue;
      }

      if (currentQuestion) {
        const option = line.match(OPTION_RE);
        if (option) {
          currentQuestion.options.push({
            label: option[1].toUpperCase(),
            text: option[2]
          });
          continue;
        }
        if (!currentQuestion.options.length) {
          currentQuestion.stem = `${currentQuestion.stem} ${line}`;
        } else if (currentQuestion.options.length) {
          const last = currentQuestion.options[currentQuestion.options.length - 1];
          last.text = `${last.text} ${line}`;
        }
      }
    }
    finishQuestion();

    const normalized = chapters
      .map((chapter) => ({
        ...chapter,
        questions: chapter.questions.map((question, index) => ({
          ...question,
          localIndex: index + 1
        }))
      }))
      .filter((chapter) => chapter.questions.length > 0);
    const total = normalized.reduce(
      (sum, chapter) => sum + chapter.questions.length,
      0
    );
    return {
      ok: total > 0,
      courseName,
      chapters: normalized,
      total,
      warnings,
      error: total > 0 ? null : "Word 中没有解析到题目"
    };
  }

  function readUint16(view, offset) {
    return view.getUint16(offset, true);
  }

  function readUint32(view, offset) {
    return view.getUint32(offset, true);
  }

  function findZipEntry(bytes, name) {
    const view = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength
    );
    let eocd = -1;
    const start = Math.max(0, bytes.length - 65557);
    for (let offset = bytes.length - 22; offset >= start; offset -= 1) {
      if (readUint32(view, offset) === 0x06054b50) {
        eocd = offset;
        break;
      }
    }
    if (eocd < 0) throw new Error("不是有效的 DOCX/ZIP 文件");
    const count = readUint16(view, eocd + 10);
    const centralOffset = readUint32(view, eocd + 16);
    let cursor = centralOffset;
    for (let index = 0; index < count; index += 1) {
      if (readUint32(view, cursor) !== 0x02014b50) break;
      const method = readUint16(view, cursor + 10);
      const compressedSize = readUint32(view, cursor + 20);
      const nameLength = readUint16(view, cursor + 28);
      const extraLength = readUint16(view, cursor + 30);
      const commentLength = readUint16(view, cursor + 32);
      const localOffset = readUint32(view, cursor + 42);
      const entryName = new TextDecoder("utf-8").decode(
        bytes.subarray(cursor + 46, cursor + 46 + nameLength)
      );
      if (entryName === name) {
        const localNameLength = readUint16(view, localOffset + 26);
        const localExtraLength = readUint16(view, localOffset + 28);
        const dataStart =
          localOffset + 30 + localNameLength + localExtraLength;
        return {
          method,
          compressed: bytes.subarray(dataStart, dataStart + compressedSize)
        };
      }
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    throw new Error("DOCX 中缺少 word/document.xml");
  }

  async function inflateBytes(bytes, options) {
    if (options && typeof options.inflateRaw === "function") {
      return new Uint8Array(options.inflateRaw(bytes));
    }
    if (typeof DecompressionStream !== "undefined") {
      const stream = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error("当前环境不支持 DOCX 解压");
  }

  async function parseDocx(arrayBuffer, options) {
    const opts = options || {};
    const bytes = new Uint8Array(arrayBuffer);
    const entry = findZipEntry(bytes, "word/document.xml");
    let xmlBytes;
    if (entry.method === 0) {
      xmlBytes = entry.compressed;
    } else if (entry.method === 8) {
      xmlBytes = await inflateBytes(entry.compressed, opts);
    } else {
      throw new Error(`不支持的 DOCX 压缩方式：${entry.method}`);
    }
    const xml = new TextDecoder("utf-8").decode(xmlBytes);
    return parseText(
      extractDocumentText(xml),
      opts.filename || "Word 题库.docx"
    );
  }

  return {
    parseText,
    parseDocx,
    extractDocumentText,
    courseNameFromFile,
    normalizeAnswer
  };
});
