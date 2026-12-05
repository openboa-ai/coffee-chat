import { Fragment, type ReactNode } from "react";

function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={idx} className="cc-mono">{part.slice(1, -1)}</code>;
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

/**
 * Text-only Markdown renderer (headings, paragraphs, bullet lists, bold, inline code).
 * Never uses dangerouslySetInnerHTML so untrusted Bean text cannot execute scripts.
 */
export function MarkdownSafe({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (key: string) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={key}>
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`ul-${index}`);
      return;
    }
    const bullet = line.match(/^[-*]\s+(.+)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    flushList(`ul-${index}`);
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      if (level === 1) blocks.push(<h1 key={index}>{renderInline(heading[2])}</h1>);
      else if (level === 2) blocks.push(<h2 key={index}>{renderInline(heading[2])}</h2>);
      else blocks.push(<h3 key={index}>{renderInline(heading[2])}</h3>);
      return;
    }
    blocks.push(<p key={index}>{renderInline(line)}</p>);
  });
  flushList("ul-end");

  return <div className="cc-markdown">{blocks}</div>;
}
