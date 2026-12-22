import "server-only";
import { Marked } from "marked";

const SAFE_LINK = /^(?:https?:|mailto:|#|\/(?!\/))/i;

/** Agents write this text: raw HTML and unusual link schemes are dropped. */
const marked = new Marked({
  renderer: {
    html: () => "",
    image: ({ text }) => text,
    link(token) {
      const text = this.parser.parseInline(token.tokens);
      if (!SAFE_LINK.test(token.href)) return text;
      return `<a href="${token.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" target="_blank" rel="noreferrer">${text}</a>`;
    },
  },
});

export const markdown = (text: string): string => marked.parse(text, { async: false });
