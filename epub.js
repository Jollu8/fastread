"use strict";

// EPUB stores its package document and chapters in a ZIP archive.
async function openEpubArchive(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = at => view.getUint16(at, true);
  const u32 = at => view.getUint32(at, true);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) &&
         !(u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length)) end--;
  if (end < Math.max(0, bytes.length - 65557)) throw new Error("Не удалось открыть архив EPUB.");
  const entries = new Map();
  const decoder = new TextDecoder();
  let at = u32(end + 16);
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(at) !== 0x02014b50) throw new Error("Повреждено оглавление архива EPUB.");
    const length = u16(at + 28);
    entries.set(decoder.decode(bytes.subarray(at + 46, at + 46 + length)), at);
    at += 46 + length + u16(at + 30) + u16(at + 32);
  }
  return async path => {
    const entry = entries.get(path);
    if (entry === undefined) throw new Error("В EPUB отсутствует файл " + path);
    if (u16(entry + 8) & 1) throw new Error("Файл EPUB зашифрован.");
    const local = u32(entry + 42);
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    const blob = file.slice(start, start + u32(entry + 20));
    const method = u16(entry + 10);
    if (method === 0) return blob.text();
    if (method !== 8) throw new Error("Этот способ сжатия EPUB не поддерживается.");
    return new Response(blob.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
}

window.readEpub = async function readEpub(file) {
  const read = await openEpubArchive(file);
  const xml = async path => {
    const doc = new DOMParser().parseFromString(await read(path), "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("Не удалось разобрать файл EPUB " + path);
    return doc;
  };
  const container = await xml("META-INF/container.xml");
  const path = container.querySelector("rootfile")?.getAttribute("full-path");
  const book = await xml(path);
  const manifest = new Map(Array.from(book.querySelectorAll("manifest > item"), item => [item.id, item]));
  const result = [];
  result.locations = [];
  for (const ref of book.querySelectorAll("spine > itemref")) {
    if (ref.getAttribute("linear") === "no") continue;
    const item = manifest.get(ref.getAttribute("idref"));
    if (!item || !/^(application\/xhtml\+xml|text\/html)$/.test(item.getAttribute("media-type"))) continue;
    const url = new URL(item.getAttribute("href"), new URL(path, "https://epub.invalid/"));
    const chapter = await xml(decodeURIComponent(url.pathname.slice(1)));
    let prose = "";
    function flush() {
      for (const word of window.FastReadContent.tokenize(prose)) result.push(word);
      prose = "";
    }
    function visit(node) {
      if (node.nodeType === 3 || node.nodeType === 4) { prose += node.nodeValue; return; }
      const tag = node.localName;
      if (["style", "script", "svg", "nav", "template"].includes(tag) || node.hasAttribute?.("hidden")) return;
      if (tag === "pre" || tag === "code" || /^h[1-6]$/.test(tag)) {
        flush();
        const text = node.textContent;
        if (text.trim()) result.push(/^h[1-6]$/.test(tag)
          ? { type: "heading", text: text.trim(), level: Number(tag[1]) }
          : { type: "code", text });
        return;
      }
      const block = /^(p|div|section|li|br|tr|blockquote)$/.test(tag);
      if (block) prose += "\n\n";
      for (const child of node.childNodes) visit(child);
      if (block) prose += "\n\n";
    }
    const body = chapter.querySelector("body");
    const start = result.length;
    if (body) visit(body);
    flush();
    if (result.length > start) {
      const title = body.querySelector("h1,h2,h3")?.textContent.trim() || chapter.querySelector("title")?.textContent.trim();
      result.locations.push({ index: start, title: title || `Раздел ${result.locations.length + 1}` });
      for (let index = start + 1; index < result.length; index++) {
        const heading = result[index];
        if (heading.type === "heading" && heading.text !== title) result.locations.push({ index, title: heading.text });
      }
    }
  }
  return result;
};
