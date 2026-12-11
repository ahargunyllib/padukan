import type { Html } from "effect/ui/html";
import { Markdown, MarkdownParser } from "effect/ui/html";

/**
 * Islands (`::Name`) are Effect UI's own syntax, not Markdown a Provider
 * writes. Closing both lists turns them back into text.
 */
const options = { islands: {}, inlineIslands: {} };

/** Parsed documents by source, so typing a Comment doesn't parse the description again. */
const parsed = new Map<string, Markdown.Document>();

const CACHE_SIZE = 64;

/**
 * Parses Markdown from a Provider. It never throws: anything outside
 * CommonMark and GFM, such as raw HTML, comes back as text.
 */
export const parseMarkdown = (source: string): Markdown.Document => {
  const cached = parsed.get(source);

  if (cached !== undefined) {
    return cached;
  }

  const { document } = MarkdownParser.parseMarkdownLenient(source, options);

  if (parsed.size >= CACHE_SIZE) {
    const oldest = parsed.keys().next();

    if (oldest.done !== true) {
      parsed.delete(oldest.value);
    }
  }

  parsed.set(source, document);

  return document;
};

/**
 * Renders a description or a Comment. Links open in a new tab, since they
 * point outside Padukan; images load lazily and send no referrer.
 */
export const MarkdownText = <M>(h: Html.H<M>, source: string) =>
  Markdown.view(h, parseMarkdown(source), {
    views: {
      Link: (_h, { title, url }, content) =>
        h.a
          .attrs({
            href: url,
            title: title._tag === "Some" ? title.value : undefined,
            target: "_blank",
            rel: "noopener noreferrer external",
          })
          .children(content),
      // An image can sit inside a link, so it can't be a link itself.
      Image: (_h, { alt, title, url }) =>
        h.img.attrs({
          src: url,
          alt,
          title: title._tag === "Some" ? title.value : undefined,
          loading: "lazy",
          decoding: "async",
          referrerpolicy: "no-referrer",
        }),
    },
  }).class("markdown");
