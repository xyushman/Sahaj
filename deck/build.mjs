/**
 * Sahaj — idea-phase deck builder.
 *
 * Run `npm run build` in this folder. Output: sahaj-idea-deck.pptx
 * Every slide is native PowerPoint geometry + text (editable), including the
 * architecture diagram. Content source: ../.context/*.md
 */

import pptxgen from "pptxgenjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { W, H, C, F, makeTools } from "./lib/theme.mjs";

import s01 from "./slides/01-cover.mjs";
import s02 from "./slides/02-idea.mjs";
import s03 from "./slides/03-differentiators.mjs";
import s04 from "./slides/04-architecture.mjs";
import s05 from "./slides/05-grounding.mjs";
import s06 from "./slides/06-language.mjs";
import s07 from "./slides/07-security.mjs";
import s08 from "./slides/08-bench.mjs";
import s09 from "./slides/09-scale.mjs";
import s10 from "./slides/10-roadmap.mjs";

const pptx = new pptxgen();
pptx.defineLayout({ name: "SAHAJ_16X9", width: W, height: H });
pptx.layout = "SAHAJ_16X9";

pptx.author = "Team Sahaj";
pptx.company = "Sahaj";
pptx.subject = "AUreka 2026 — idea-phase deck for Sahaj, trust-first conversational search for AU Small Finance Bank";
pptx.title = "Sahaj — search that shows its receipts";
pptx.lang = "en-US";
pptx.theme = { headFontFace: F.serif, bodyFontFace: F.sans, lang: "en-US" };

const T = makeTools(pptx);
const slides = [s01, s02, s03, s04, s05, s06, s07, s08, s09, s10];

slides.forEach((render) => render(T));

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "sahaj-idea-deck.pptx");
await pptx.writeFile({ fileName: out });

console.log(`Wrote ${out}`);
console.log(`Slides: ${slides.length}  ·  layout: ${W} x ${H} in  ·  accent: #${C.red}`);
