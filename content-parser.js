(function (root) {
  "use strict";

  const PAIRS = new Map([["(", ")"], ["[", "]"], ["{", "}"], ["«", "»"], ["“", "”"], ["„", "“"], ["\"", "\""], ["‘", "’"], ["'", "'"]]);
  const QUOTES = new Set(["«", "“", "„", "\"", "‘", "'"]);
  const CLOSERS = new Set([")", "]", "}"]);
  const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", laquo: "«", raquo: "»", copy: "©", reg: "®", trade: "™", bull: "•", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };

  function decodeEntities(value) {
    return String(value || "").replace(/&(#x[\da-f]+|#\d+|[a-z][\da-z]+);/gi, (entity, name) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? entity;
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code) : "�";
    });
  }

  function isBoundary(character) {
    return !character || /[\s([{«“„‘]/u.test(character);
  }

  // Scan once rather than repeatedly looking ahead from unmatched openers.
  function matchingGroups(text) {
    const matches = new Map();
    const stack = [];
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (character === "\\") { index += 1; continue; }
      if (QUOTES.has(character) && isBoundary(text[index - 1])) {
        let end = index + 1;
        while (end < text.length) {
          if (text[end] === "\\") { end += 2; continue; }
          if (text[end] === PAIRS.get(character)) break;
          end += 1;
        }
        if (end < text.length) { matches.set(index, end + 1); index = end; }
      } else if (PAIRS.has(character) && !QUOTES.has(character) && (stack.length || isBoundary(text[index - 1]))) {
        stack.push({ start: index, close: PAIRS.get(character) });
      } else if (CLOSERS.has(character)) {
        if (stack.length && character === stack[stack.length - 1].close) {
          matches.set(stack.pop().start, index + 1);
        } else stack.length = 0;
      }
    }
    return matches;
  }

  // Match complete expressions before interpreting their parentheses as prose.
  const atom = String.raw`(?:\d+(?:[.,]\d+)?|(?:sin|cos|log|sqrt|[\p{L}])\([^()\n]+\)|(?:mc|[a-zA-Zα-ωΑ-Ω])\d*|[√∑]?\([^()\n]+\))`;
  const expression = new RegExp(String.raw`${atom}[²³]?(?:[ \t]*[=≈≤≥±+*/^×÷−-][ \t]*[-+]?${atom}[²³]?)+[.,;:!?]?(?=\s|$)`, "uy");
  const literal = /(?:https?:\/\/|www\.)\S+|\$[^$\n]+\$[.,;:!?]?|\\\(.+?\\\)[.,;:!?]?|\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s+\d{4}(?: +г\.)?[.,;:!?]?|[+-]?\d+(?:[.,]\d+)?[ \t]+(?:°[CFС]|%|кг|мг|г|км|см|мм|м|мл|л|ч|мин|с|МБ|ГБ|МГц|Гц|Вт|kg|mg|g|km|cm|mm|m|ms|s|MB|GB|Hz|W)(?:[²³]|\/(?:ч|с|s|h))?[.,;:!?]?(?=\s|$)/uy;

  function codeKind(s, next = "") {
    if (/^(?:from\s+[\w.]+\s+import\s+|import\s+[\w.]+(?:\s+as\s+\w+|,\s*[\w.]+)*$|(?:async\s+)?(?:def|class|if|for|while|with|elif|except)\s+.+:\s*(?:#.*)?$)/.test(s)) return "python";
    if (/^(?:export\s+)?(?:async\s+)?(?:function\s*[\w$]*\s*\(|(?:const|let|var)\s+[\w$]+\s*=|class\s+\w+.*\{|import\s+.+\s+from\s+)|=>\s*[{(\w]/.test(s)) return "js";
    if (/^#include\s*[<"]|^(?:using namespace \w+;|(?:std::)?(?:cout|cin)\s*(?:<<|>>)|(?:int|void|double|float|bool|char|auto|string)\s+\w+\s*[=(;])/.test(s)) return "cpp";
    if (/^(?:INSERT INTO|UPDATE\s+\w+\s+SET|(?:CREATE|DROP|ALTER) TABLE|DELETE FROM)\s+\S/i.test(s) ||
        (/^SELECT\b/i.test(s) && (/\sFROM\s|\s(?:\*|\d+);?$|;$/i.test(s) ||
          /^FROM\s/i.test(next) || /^SELECT(?:\s+[\w.]+,)?$/i.test(s) && /^[\w.]+[, ]/.test(next)))) return "sql";
    if (/^(?:<!doctype html>|<[a-z][\w:-]*(?:\s+[^>]*)?\/?>(?:.*<\/[\w:-]+>)?)$/i.test(s)) return "html";
    if (/^[.#]?[\w-][\w >,:.#-]*\{(?:\s*|[^}]*:[^}]*\})$/.test(s)) return "css";
    if (/^(?:\$\s+[a-zA-Z./_-]+|(?:sudo\s+)?(?:git|npm|npx|yarn|pnpm|pip3?|docker)\s+[\w@-]+|(?:sudo\s+)?(?:cd|echo|mkdir)\s+\S+|(?:python3?|node|curl|wget|ls|grep|cat|chmod|bash)\s+(?:[-./~"']|\S+[./]|https?:)|(?:ls|pwd|whoami|clear)$)/.test(s)) return "shell";
    if (/^(?:[\w$.]+\([^;]*\);?|(?:if|for|while|switch)\s*\(.*\)\s*\{)$/.test(s) ||
        /^[\w$.]+\s*=\s*(?:["'[{]|[\w.]+\(|.+;$)/.test(s) ||
        (/^[\w$.]+\s*=\s*.+/.test(s) && /^(?:print|console\.log)\(/.test(next))) return "code";
    return "";
  }

  function rawBlock(lines, start, formulasOnly) {
    const first = lines[start].trim();
    if (!first) return;
    let end = start + 1;
    const block = (type, language = "") => ({ end, item: { type, text: lines.slice(start, end).join("\n"), language } });
    const close = first.startsWith("$$") ? "$$" : first.startsWith("\\[") ? "\\]" : "";
    if (close) {
      while (end <= lines.length && lines[end - 1].trim() &&
             !(lines[end - 1].trim().endsWith(close) && (end > start + 1 || first.length > 2))) end++;
      if (end <= lines.length && lines[end - 1].trim().endsWith(close)) return block("formula");
      return;
    }
    const math = /^(?!.*[a-zA-Z]{3,}\s+[a-zA-Z]{2,})[a-zA-Zα-ωΑ-Ω\d\s.,=≈≤≥±+*/^×÷−()²³√-]+$/u;
    if (/[=≈≤≥]/.test(first) && math.test(first) && !/==|=>/.test(first)) {
      while (end < lines.length) {
        const s = lines[end].trim();
        if (!s || !math.test(s) || !(/^[=+*/−-]|[=≈≤≥]/.test(s) || /[=+*/−-]$/.test(lines[end - 1].trim()))) break;
        end++;
      }
      if (end > start + 1) {
        if (!/^(?:print|console\.log)\(/.test(lines[end]?.trim() || "")) return block("formula");
        if (!formulasOnly) {
          end++;
          return block("code");
        }
      }
      end = start + 1;
    }
    if (formulasOnly) return;
    if (/^[{[]/.test(first) && (first.length === 1 || /^(?:\{\s*"|\[\s*["{\d])/.test(first))) {
      let depth = 0;
      for (let i = start; i < lines.length; i++) {
        if (i > start && !/^\s*(?:["{}\[\]\d,-]|true|false|null|$)/.test(lines[i])) break;
        for (const token of lines[i].matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]]/g)) {
          if (token[0][0] !== '"') depth += CLOSERS.has(token[0]) ? -1 : 1;
        }
        if (depth <= 0) {
          const text = lines.slice(start, i + 1).join("\n");
          try { JSON.parse(text); return { end: i + 1, item: { type: "code", text, language: "json" } }; }
          catch { break; }
        }
      }
    }
    const comment = /^(?:#|\/\/|\/\*|\* |-- )/;
    let kind = codeKind(first, (lines[end] || "").trim());
    if (!kind && comment.test(first)) kind = codeKind((lines[end] || "").trim());
    if (kind) {
      for (let i = end; i < lines.length; i++) {
        const s = lines[i].trim();
        if (!s) continue;
        const previous = lines[end - 1].trim();
        const sql = kind === "sql" && !previous.endsWith(";") &&
          (/^(?:from|where|(?:left |inner )?join|order by|group by|having|limit|and|or|values|set)\s+/i.test(s) ||
           (/^SELECT$|,$/i.test(previous) && /^[\w.*]+(?:,|$|\s+FROM\s+)/i.test(s)));
        const continuation = /^[{}()[\];,]+$|^<\/[\w:-]+>$|^(?:else|try|finally):$|^}\s*else\s*\{|^(?:return|throw|await|yield|pass|break|continue)(?:;|$)/.test(s) ||
          (/^\s/.test(lines[i]) && /[;,:]$|[=(){}]|[+*/-]=|^(?:return|throw|await|yield)\s|^[\w$]+:\s/.test(s)) ||
          (kind === "css" && /^[\w-]+\s*:\s*.+;?$/.test(s)) ||
          (kind === "html" && /^<[\w-]+[^>]*>$/.test(previous) && !s.startsWith("<") && /^<\//.test((lines[i + 1] || "").trim()));
        const nextKind = codeKind(s);
        if (i > end && nextKind && nextKind !== kind && ![kind, nextKind].includes("code")) break;
        if (i > end && !nextKind && !/^\s/.test(lines[i]) && !/^[})\]]/.test(s)) break;
        if (!(sql || continuation || nextKind || comment.test(s))) break;
        end = i + 1;
      }
      return block("code", kind === "code" ? "" : kind);
    }

  }

  function tokenizeProse(text) {
    const result = [];
    // Paragraph boundaries also bound bracket/quote lookahead.
    for (const paragraph of String(text || "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split(/\n\s*\n/u)) {
      const matches = matchingGroups(paragraph);
      let index = 0;
      let plain = "";
      const flush = () => {
        result.push(...plain.trim().split(/\s+/u).filter(Boolean));
        plain = "";
      };
      while (index < paragraph.length) {
        const character = paragraph[index];
        if (!index || /\s/.test(paragraph[index - 1])) {
          literal.lastIndex = expression.lastIndex = index;
          const match = literal.exec(paragraph) || expression.exec(paragraph);
          if (match) {
            flush();
            result.push(match[0]);
            index += match[0].length;
            continue;
          }
        }
        if (PAIRS.has(character) && isBoundary(paragraph[index - 1])) {
          let end = matches.get(index) ?? -1;
          if (end > index) {
            while (/[.,;:!?…]/u.test(paragraph[end] || "") && end < paragraph.length) end += 1;
            flush();
            result.push({ type: "group", text: paragraph.slice(index, end).replace(/\s+/gu, " ") });
            index = end;
            continue;
          }
        }
        plain += character;
        index += 1;
      }
      flush();
    }
    return result;
  }

  function tokenize(text, formulasOnly = false) {
    const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    const segments = [];
    let prose = [];
    const flush = () => { segments.push(...tokenizeProse(prose.join("\n"))); prose = []; };
    for (let index = 0; index < lines.length; index += 1) {
      const fence = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)[^\n]*$/.exec(lines[index]);
      if (!fence) {
        const block = rawBlock(lines, index, formulasOnly);
        if (!block) prose.push(lines[index]);
        else {
          flush();
          segments.push(block.item);
          index = block.end - 1;
        }
        continue;
      }
      const fenceCharacter = fence[1][0];
      const closing = new RegExp(`^ {0,3}${fenceCharacter}{${fence[1].length},}\\s*$`);
      let end = index + 1;
      while (end < lines.length && !closing.test(lines[end])) end += 1;
      flush();
      const code = lines.slice(index + 1, end).join("\n");
      if (code.trim()) segments.push({ type: "code", text: code, language: fence[2] || "" });
      index = end;
    }
    flush();
    return segments;
  }

  function htmlText(value) {
    return decodeEntities(String(value || "")
      .replace(/<!--([\s\S]*?)-->/g, "")
      .replace(/<(script|style|iframe|object|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<img\b[^>]*\balt\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi, (_, double, single) => double ?? single ?? "")
      .replace(/<(?:br|hr)\b[^>]*>|<\/(?:p|div|li|h[1-6]|section|article|blockquote|tr)>/gi, "\n")
      .replace(/<[^>]*>/g, ""));
  }

  function readMarkdown(text) {
    const marked = root.marked;
    if (!marked || typeof marked.lexer !== "function") {
      throw new Error("Обработчик Markdown недоступен. Перезагрузите приложение и попробуйте ещё раз.");
    }
    const result = [];
    let prose = "";
    const flush = () => { result.push(...tokenize(prose, true)); prose = ""; };

    function inlinePlain(tokens, fallback = "") {
      if (!Array.isArray(tokens)) return decodeEntities(fallback);
      let hidden = null;
      let value = "";
      for (const token of tokens) {
        if (token.type === "html") {
          const html = token.raw || token.text || "";
          const opening = /^<(script|style|iframe|object|template)\b/i.exec(html);
          if (opening) {
            if (!new RegExp(`</${opening[1]}\\s*>`, "i").test(html)) hidden = opening[1].toLowerCase();
            continue;
          }
          if (hidden && new RegExp(`</${hidden}\\s*>`, "i").test(html)) { hidden = null; continue; }
          if (!hidden) value += htmlText(html);
        } else if (!hidden) {
          if (token.type === "br") value += " ";
          else if (token.type === "image") value += decodeEntities(token.text);
          else if (token.tokens) value += inlinePlain(token.tokens, token.text);
          else value += decodeEntities(token.text ?? token.raw ?? "");
        }
      }
      return value;
    }

    function visitInline(tokens, fallback = "") {
      if (!Array.isArray(tokens)) { prose += decodeEntities(fallback); return; }
      let hidden = null;
      for (const token of tokens) {
        if (token.type === "html") {
          const html = token.raw || token.text || "";
          const opening = /^<(script|style|iframe|object|template)\b/i.exec(html);
          if (opening) {
            if (!new RegExp(`</${opening[1]}\\s*>`, "i").test(html)) hidden = opening[1].toLowerCase();
            continue;
          }
          if (hidden && new RegExp(`</${hidden}\\s*>`, "i").test(html)) { hidden = null; continue; }
          if (!hidden) prose += htmlText(html);
          continue;
        }
        if (hidden) continue;
        if (token.type === "codespan") {
          flush();
          result.push({ type: "code", text: decodeEntities(token.text), language: "" });
        } else if (token.type === "br") prose += " ";
        else if (token.type === "image") prose += decodeEntities(token.text);
        else if (token.tokens) visitInline(token.tokens, token.text);
        else prose += decodeEntities(token.text ?? token.raw ?? "");
      }
    }

    function visitBlock(tokens) {
      for (const token of tokens) {
        if (token.type === "space" || token.type === "hr" || token.type === "def") { flush(); continue; }
        if (token.type === "heading") {
          flush();
          const heading = inlinePlain(token.tokens, token.text).replace(/\s+/gu, " ").trim();
          if (heading) result.push({ type: "heading", text: heading, level: token.depth || 1 });
        } else if (token.type === "code") {
          flush();
          if (token.text?.trim()) result.push({ type: "code", text: token.text, language: (token.lang || "").split(/\s/u)[0] });
        } else if (token.type === "table") {
          flush();
          const rows = [token.header, ...token.rows].map((row) => row.map((cell) => inlinePlain(cell.tokens, cell.text).trim()));
          const widths = rows[0].map((_, index) => Math.max(...rows.map((row) => Array.from(row[index] || "").length)));
          const formatted = rows.map((row, rowIndex) => {
            const line = row.map((cell, index) => cell + " ".repeat(Math.max(0, widths[index] - Array.from(cell).length))).join("  ").trimEnd();
            return rowIndex === 0 ? `${line}\n${widths.map((width) => "─".repeat(width)).join("  ")}` : line;
          }).join("\n");
          result.push({ type: "table", text: formatted });
        } else if (token.type === "list") {
          flush();
          for (const item of token.items) { visitBlock(item.tokens || []); flush(); }
        } else if (token.type === "blockquote") {
          flush();
          visitBlock(token.tokens || []);
          flush();
        } else if (token.type === "html") {
          flush();
          result.push(...tokenizeProse(htmlText(token.text || token.raw)));
        } else {
          visitInline(token.tokens, token.text || token.raw || "");
          flush();
        }
      }
    }

    visitBlock(marked.lexer(String(text || ""), { gfm: true }));
    flush();
    return result;
  }

  // A hard hyphen in typeset text can be either a wrap or part of the word.
  function joinPdfLines(lines) {
    return lines.join("\n").replace(/(\p{L}+)([-\u00ad])\n(?=(\p{Ll}+))/gu, (_, left, dash, right) => {
      const compound = dash === "-" && (/^(?:то|либо|нибудь|ка|таки)$/iu.test(right) ||
        /^(?:кое|по|во|из|вице|мини|экс|бизнес|онлайн|интернет)$/iu.test(left) ||
        left.toLowerCase() === right);
      return left + (compound ? "-" : "");
    }).replace(/\n/g, " ");
  }

  function cleanPdfPages(pages) {
    const repeats = new Map();
    const key = line => line.edge + ":" + line.text.replace(/\d+/g, "#");
    for (const lines of pages) {
      const keys = new Set([lines[0], lines.at(-1)].filter(line => line?.edge).map(key));
      for (const value of keys) repeats.set(value, (repeats.get(value) || 0) + 1);
    }
    const cleaned = pages.map((lines, page) => lines.filter((line, index) => {
      if (!line.edge || (index !== 0 && index !== lines.length - 1)) return true;
      if (line.text === String(page + 1)) return false;
      return (repeats.get(key(line)) || 0) < Math.max(3, Math.ceil(pages.length * .03));
    }).map(line => line.text));
    for (let page = 1; page < cleaned.length; page++) {
      const before = cleaned[page - 1], after = cleaned[page];
      const tail = before.at(-1);
      const head = after[0]?.match(/^(\p{Ll}+[.,;:!?»”)]*)(?:\s+|$)/u);
      if (tail && /\p{L}[-\u00ad]$/u.test(tail) && head) {
        before[before.length - 1] = joinPdfLines([tail, head[1]]);
        after[0] = after[0].slice(head[0].length);
        if (!after[0]) after.shift();
      }
    }
    return cleaned;
  }

  const api = { version: 6, tokenize, readMarkdown, cleanPdfPages, joinPdfLines };
  root.FastReadContent = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
