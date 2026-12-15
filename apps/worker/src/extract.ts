import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

type Parent = DefaultTreeAdapterTypes.ParentNode;
type Node = DefaultTreeAdapterTypes.ChildNode;
type Section = { heading: string; anchor: string | null; text: string; tableHeader?: string };
export type Passage = Section;
export type Document = {
  title: string;
  kind: "html" | "pdf";
  lang: string | null;
  sections: Section[];
  links: string[];
};

const SKIP = new Set([
  "script",
  "style",
  "template",
  "noscript",
  "nav",
  "footer",
  "header",
  "aside",
  "svg",
  "form",
]);
const BLOCK = /^(p|li|div|section|tr|article|main|br|ul|ol|blockquote)$/u;

function tidy(text: string): string {
  return text.replace(/\s+/gu, " ").trim().normalize("NFC");
}

function elements(parent: Parent): DefaultTreeAdapterTypes.Element[] {
  return parent.childNodes.flatMap((node) => ("tagName" in node ? [node, ...elements(node)] : []));
}

function rawText(node: Node): string {
  if ("value" in node) return node.value;
  if (
    !("tagName" in node) ||
    SKIP.has(node.tagName) ||
    node.attrs.some(
      ({ name, value }) => name === "hidden" || (name === "aria-hidden" && value === "true"),
    )
  )
    return "";
  const text = node.childNodes
    .map(rawText)
    .join(["td", "th"].includes(node.tagName) ? "" : BLOCK.test(node.tagName) ? " " : "");
  return BLOCK.test(node.tagName) || ["td", "th"].includes(node.tagName) ? ` ${text} ` : text;
}

function htmlDocument(source: string, url: string): Document {
  const dom = parse(source);
  const all = elements(dom);
  const attr = (node: DefaultTreeAdapterTypes.Element | undefined, name: string) =>
    node?.attrs.find((item) => item.name === name)?.value;
  const titleEl = all.find((node) => node.tagName === "title");
  const title = (titleEl && tidy(rawText(titleEl))) || new URL(url).pathname;
  const root =
    all.find((node) => node.tagName === "main" || attr(node, "role") === "main") ??
    all.find((node) => node.tagName === "body");
  const sections: Section[] = [];
  let heading = title;
  let anchor: string | null = null;
  let parts: string[] = [];
  const flush = () => {
    const text = tidy(parts.join(""));
    if (text) sections.push({ heading, anchor, text });
    parts = [];
  };
  const walk = (node: Node): void => {
    if (!("tagName" in node)) {
      parts.push(rawText(node));
      return;
    }
    if (
      SKIP.has(node.tagName) ||
      attr(node, "hidden") !== undefined ||
      attr(node, "aria-hidden") === "true"
    )
      return;
    if (/^h[1-6]$/u.test(node.tagName)) {
      flush();
      heading = tidy(rawText(node)) || title;
      const id = attr(node, "id");
      anchor = id ? encodeURIComponent(id) : null;
      return;
    }
    const block = BLOCK.test(node.tagName) || node.tagName === "td" || node.tagName === "th";
    if (block) parts.push(" ");
    node.childNodes.forEach(walk);
    if (block) parts.push(" ");
  };
  if (root) root.childNodes.forEach(walk);
  flush();

  return {
    title,
    kind: "html",
    lang:
      attr(
        all.find((node) => node.tagName === "html"),
        "lang",
      ) ?? null,
    sections,
    links: all
      .filter((node) => node.tagName === "a")
      .map((node) => attr(node, "href") ?? "")
      .filter((url) => /\.pdf(?:$|[?#])/iu.test(url)),
  };
}

type PdfTextItem = {
  str: string;
  transform: number[];
  width: number;
  height: number;
  hasEOL: boolean;
};

// PDF text arrives as positioned fragments. Retain line and column boundaries
// before chunking so a numeric value stays next to its row and column labels.
export function pdfPageSections(items: PdfTextItem[], pageNumber: number): Section[] {
  const lines: Array<{ text: string; height: number }> = [];
  let line = "";
  let height = 0;
  let previous: PdfTextItem | undefined;
  const flush = () => {
    if (line.trim()) lines.push({ text: tidy(line), height });
    line = "";
    height = 0;
    previous = undefined;
  };
  for (const item of items) {
    if (previous && Math.abs(item.transform[5]! - previous.transform[5]!) > Math.max(2, height / 2))
      flush();
    if (item.str.trim()) {
      const gap = previous ? item.transform[4]! - previous.transform[4]! - previous.width : 0;
      line += (line ? (gap > Math.max(10, item.height * 1.25) ? " | " : " ") : "") + item.str;
      height = Math.max(height, item.height);
      previous = item;
    }
    if (item.hasEOL) flush();
  }
  flush();
  const page = `Page ${pageNumber}`;
  const anchor = `page=${pageNumber}`;
  const sizes = lines.map(({ height }) => height).sort((a, b) => a - b);
  const bodySize = sizes[Math.floor(sizes.length / 2)] ?? 0;
  const sections: Section[] = [];
  let heading = page;
  let prose: string[] = [];
  const flushProse = () => {
    if (prose.length) sections.push({ heading, anchor, text: prose.join(" ") });
    prose = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const { text, height } = lines[i]!;
    if (text.includes(" | ") && lines[i + 1]?.text.includes(" | ")) {
      flushProse();
      const rows = [text];
      while (lines[i + 1]?.text.includes(" | ")) rows.push(lines[++i]!.text);
      const tableHeader = !/\p{N}/u.test(text) ? rows.shift() : undefined;
      sections.push({ heading, anchor, text: rows.join("\n"), tableHeader });
    } else if (text.length <= 100 && height > bodySize * 1.25 && !text.includes(" | ")) {
      flushProse();
      heading = text;
    } else {
      prose.push(text);
    }
  }
  flushProse();
  return sections;
}

export async function extractDocument(
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string,
  url: string,
): Promise<Document> {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-") {
    const packageRoot = pathToFileURL(
      createRequire(import.meta.url).resolve("pdfjs-dist/package.json"),
    );
    const task = getDocument({
      data: bytes,
      isEvalSupported: false,
      useSystemFonts: false,
      standardFontDataUrl: fileURLToPath(new URL("standard_fonts/", packageRoot)),
      cMapUrl: fileURLToPath(new URL("cmaps/", packageRoot)),
      cMapPacked: true,
    });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 500) throw new Error("PDF exceeds the 500-page extraction limit");
      const { info } = await pdf.getMetadata();
      const metadata = info as { Title?: string };
      const title = tidy(metadata.Title ?? "") || new URL(url).pathname.split("/").at(-1) || "PDF";
      const sections: Section[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const { items } = await page.getTextContent();
        sections.push(
          ...pdfPageSections(
            items.filter((item) => "str" in item),
            pageNumber,
          ),
        );
        page.cleanup();
      }
      return { title, kind: "pdf", lang: null, sections, links: [] };
    } finally {
      await task.destroy();
    }
  }
  if (!/^(text\/html|application\/xhtml\+xml)(?:\s*;|$)/iu.test(contentType)) {
    throw new Error("Unsupported response type");
  }
  return htmlDocument(new TextDecoder().decode(bytes), url);
}

export function makePassages(document: Document): Passage[] {
  const passages: Passage[] = [];
  for (const section of document.sections) {
    if (
      document.kind === "pdf" &&
      (section.tableHeader || section.text.includes("\n")) &&
      section.text
        .split("\n")
        .every((row) => row.length + (section.tableHeader?.length ?? 0) <= 1600)
    ) {
      const rows = section.text.split("\n");
      let rowBatch: string[] = [];
      let length = section.tableHeader?.length ?? 0;
      const pushRows = () => {
        if (rowBatch.length)
          passages.push({
            heading: section.heading,
            anchor: section.anchor,
            text: [section.tableHeader, ...rowBatch].filter(Boolean).join("\n"),
          });
        rowBatch = [];
        length = section.tableHeader?.length ?? 0;
      };
      for (const row of rows) {
        if (length + row.length > 1600) pushRows();
        rowBatch.push(row);
        length += row.length + 1;
      }
      pushRows();
      continue;
    }
    const words = [section.tableHeader, section.text]
      .filter(Boolean)
      .join(" ")
      .split(/\s+/u)
      .flatMap((word) => word.match(/.{1,500}/gu) ?? []);
    let offset = 0;
    while (offset < words.length) {
      let end = offset;
      let length = 0;
      while (end < words.length && end - offset < 200 && length + words[end]!.length < 1600) {
        length += words[end]!.length + 1;
        end += 1;
      }
      passages.push({ ...section, text: words.slice(offset, end).join(" ") });
      if (end === words.length) break;
      offset = Math.max(offset + 1, end - 25);
    }
  }
  return passages;
}

export function documentHash(document: Document): string {
  return createHash("sha256")
    .update(JSON.stringify([document.title, document.kind, document.lang, document.sections]))
    .digest("hex");
}
