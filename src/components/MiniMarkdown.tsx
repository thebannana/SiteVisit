import { Fragment, type ReactNode } from "react";

const TOKEN = /(\*\*[\s\S]+?\*\*|<mark>[\s\S]+?<\/mark>|\*[^*\n]+\*|_[^_\n]+_)/;

/** Renders the small Markdown subset used in Reonic descriptions (bold, italic, <mark>) as React nodes — no raw HTML. */
function render(text: string, key = "m"): ReactNode[] {
  return text.split(TOKEN).map((part, i) => {
    const k = `${key}-${i}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={k}>{render(part.slice(2, -2), k)}</strong>;
    if (part.startsWith("<mark>") && part.endsWith("</mark>"))
      return (
        <mark key={k} className="rounded bg-yellow-100 px-0.5 text-inherit">
          {render(part.slice(6, -7), k)}
        </mark>
      );
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_")))
      if (part.length > 2) return <em key={k}>{render(part.slice(1, -1), k)}</em>;
    return <Fragment key={k}>{part.replace(/<\/?[a-z][^>]*>/gi, "")}</Fragment>;
  });
}

export function MiniMarkdown({ text, className }: { text: string; className?: string }) {
  return <p className={className}>{render(text)}</p>;
}
