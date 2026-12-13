import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

type Parent = DefaultTreeAdapterTypes.ParentNode;
type Node = DefaultTreeAdapterTypes.ChildNode;
type Section = { heading: string; anchor: string | null; text: string };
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
        const text = tidy(items.map((item) => ("str" in item ? item.str : "")).join(" "));
        if (text)
          sections.push({ heading: `Page ${pageNumber}`, anchor: `page=${pageNumber}`, text });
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
    const words = section.text.split(/\s+/u).flatMap((word) => word.match(/.{1,500}/gu) ?? []);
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
