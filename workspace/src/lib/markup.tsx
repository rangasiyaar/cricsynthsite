import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Person } from "../data/types";
import { segments } from "./chat";

// A small, safe message format: **bold**, *italic* or _italic_, `code`, ``` code blocks ```,
// "- " lists, "1. " lists, "> " quotes and bare links. Builds React elements; never injects HTML.

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s\n][^*\n]*\*)|(\b_[^_\s\n][^_\n]*_\b)|(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

interface Ctx {
  mentions: string[];
  people: Pick<Person, "id" | "name">[];
  meId: string;
}

function mentionText(text: string, ctx: Ctx, key: string): ReactNode[] {
  // @channel and @here are shown as chips too.
  const parts = text.split(/(@channel\b|@here\b)/g);
  return parts.flatMap((part, i): ReactNode[] => {
    if ((part === "@channel" || part === "@here") && ctx.mentions.includes(part)) return [<span key={`${key}-e${i}`} className="mention me">{part}</span>];
    return segments(part, ctx.mentions, ctx.people).map((s, j) =>
      s.kind === "mention" ? (
        <Link key={`${key}-${i}-${j}`} to={`/people/${s.personId}`} className={`mention${s.personId === ctx.meId ? " me" : ""}`}>{s.text}</Link>
      ) : (
        <Fragment key={`${key}-${i}-${j}`}>{s.text}</Fragment>
      ),
    );
  });
}

export function inline(text: string, ctx: Ctx, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(...mentionText(text.slice(last, at), ctx, `${key}t${n}`));
    const [tok] = m;
    const k = `${key}m${n++}`;
    if (m[1]) out.push(<code key={k}>{tok.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k}>{inline(tok.slice(2, -2), ctx, k)}</strong>);
    else if (m[3] || m[4]) out.push(<em key={k}>{inline(tok.slice(1, -1), ctx, k)}</em>);
    else if (m[5]) out.push(<a key={k} href={tok} target="_blank" rel="noopener noreferrer nofollow">{tok}</a>);
    last = at + tok.length;
  }
  if (last < text.length) out.push(...mentionText(text.slice(last), ctx, `${key}t${n}`));
  return out;
}

function blocks(text: string, ctx: Ctx, key: string): ReactNode[] {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  let b = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*] /, ""));
      out.push(<ul key={`${key}b${b++}`}>{items.map((t, j) => <li key={j}>{inline(t, ctx, `${key}u${b}${j}`)}</li>)}</ul>);
    } else if (/^\s*\d+[.)] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)] /.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)] /, ""));
      out.push(<ol key={`${key}b${b++}`}>{items.map((t, j) => <li key={j}>{inline(t, ctx, `${key}o${b}${j}`)}</li>)}</ol>);
    } else if (/^> ?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^> ?/.test(lines[i])) q.push(lines[i++].replace(/^> ?/, ""));
      out.push(<blockquote key={`${key}b${b++}`}>{q.map((t, j) => <Fragment key={j}>{j > 0 && <br />}{inline(t, ctx, `${key}q${b}${j}`)}</Fragment>)}</blockquote>);
    } else {
      const para: string[] = [];
      while (i < lines.length && !/^\s*[-*] /.test(lines[i]) && !/^\s*\d+[.)] /.test(lines[i]) && !/^> ?/.test(lines[i])) para.push(lines[i++]);
      out.push(
        <p key={`${key}b${b++}`}>
          {para.map((t, j) => <Fragment key={j}>{j > 0 && <br />}{inline(t, ctx, `${key}p${b}${j}`)}</Fragment>)}
        </p>,
      );
    }
  }
  return out;
}

/** Renders a message body. */
export function renderMarkup(text: string, ctx: Ctx): ReactNode[] {
  const parts = text.split("```");
  return parts.flatMap((part, i): ReactNode[] => {
    if (i % 2 === 1) return [<pre key={`c${i}`}><code>{part.replace(/^\w*\n/, "").replace(/\n$/, "")}</code></pre>];
    const t = part.replace(/^\n+|\n+$/g, "");
    return t ? blocks(t, ctx, `s${i}`) : [];
  });
}

/** Plain text for previews and notifications: formatting marks removed. */
export function plain(text: string): string {
  return text.replace(/```\w*\n?/g, "").replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|\s)[*_]([^*_]+)[*_]/g, "$1$2").replace(/^> ?/gm, "").replace(/\s+/g, " ").trim();
}
