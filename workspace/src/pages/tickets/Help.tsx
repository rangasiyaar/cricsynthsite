import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { actions, useData, useMe } from "../../data/store";
import type { Article, ArticleAudience, Queue } from "../../data/types";
import { articleUrl, matchesArticle } from "../../lib/desk";
import { relative } from "../../lib/chat";
import { renderMarkup } from "../../lib/markup";
import { can } from "../../lib/permissions";
import { QUEUE_LABEL } from "../../lib/tickets";
import { useNow } from "../../lib/useNow";
import { DeskNav } from "./DeskNav";

/** Support staff, managers and admins write help articles. */
export function canEditArticles(p: { roles: string[]; teamId: string }): boolean {
  return can(p as never, "tickets.manage") || p.teamId === "support" || p.roles.includes("admin");
}

export function HelpList() {
  const d = useData();
  const me = useMe()!;
  const now = useNow();
  const [q, setQ] = useState("");
  const [audience, setAudience] = useState<"" | ArticleAudience | "draft">("");
  const editor = canEditArticles(me);
  const list = d.articles
    .filter((a) => (editor || !a.draft) && matchesArticle(a, q))
    .filter((a) => (audience === "draft" ? a.draft : audience ? a.audience === audience && !a.draft : true))
    .sort((a, b) => b.uses - a.uses || b.updatedAt.localeCompare(a.updatedAt));
  const person = (id: string) => d.people.find((p) => p.id === id);

  return (
    <>
      <DeskNav />
      <div className="page-head">
        <div>
          <h1>Help articles</h1>
          <p>Answers to send customers, and how-tos for staff. Suggested while you write tickets.</p>
        </div>
        {editor && <Link className="btn primary" to="/tickets/help/new">New article</Link>}
      </div>
      <div className="filters two">
        <input className="input" type="search" placeholder="Search articles" aria-label="Search articles" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="Show" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
          <option value="">All articles</option>
          <option value="public">For customers</option>
          <option value="internal">Staff only</option>
          {editor && <option value="draft">Drafts</option>}
        </select>
      </div>
      {list.length === 0 ? (
        <div className="card empty">
          <h2>No articles match</h2>
          <p>Try other words{editor ? ", or write a new one." : "."}</p>
        </div>
      ) : (
        <div className="article-list">
          {list.map((a) => (
            <Link key={a.id} to={`/tickets/help/${a.id}`} className="card article-card">
              <div className="row-gap wrap">
                <b>{a.title}</b>
                {a.draft ? <span className="chip warn">Draft</span> : a.audience === "internal" ? <span className="chip">Staff only</span> : <span className="chip accent">For customers</span>}
              </div>
              <span className="muted small">
                {a.queue ? `${QUEUE_LABEL[a.queue]} · ` : ""}updated {relative(a.updatedAt, now)} by {person(a.authorId)?.first ?? "a former member"} · used {a.uses} times
                {a.helpful.up + a.helpful.down > 0 && ` · ${Math.round((a.helpful.up / (a.helpful.up + a.helpful.down)) * 100)}% found it helpful`}
              </span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

export function HelpArticle() {
  const { articleId = "" } = useParams();
  const d = useData();
  const me = useMe()!;
  const now = useNow();
  const nav = useNavigate();
  const [voted, setVoted] = useState(false);
  const [copied, setCopied] = useState(false);
  const a = d.articles.find((x) => x.id === articleId);
  if (!a || (a.draft && !canEditArticles(me))) {
    return (
      <div className="card empty">
        <h2>Article not found</h2>
        <p><Link to="/tickets/help">Back to help articles</Link></p>
      </div>
    );
  }
  const author = d.people.find((p) => p.id === a.authorId);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(articleUrl(a));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="article-page">
      <Link to="/tickets/help" className="back-link">‹ Help articles</Link>
      <article className="card article-body">
        <div className="row-gap wrap">
          {a.draft ? <span className="chip warn">Draft</span> : a.audience === "internal" ? <span className="chip">Staff only</span> : <span className="chip accent">For customers</span>}
          {a.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
        </div>
        <h1>{a.title}</h1>
        <p className="muted small">
          {author?.name ?? "A former member"} · updated {relative(a.updatedAt, now)}
          {a.queue && ` · ${QUEUE_LABEL[a.queue]}`}
        </p>
        <div className="msg-text">{renderMarkup(a.body, { people: d.people, mentions: [], meId: me.id })}</div>
      </article>
      <div className="row-gap wrap article-foot">
        {voted ? (
          <span className="muted">Thanks for the feedback.</span>
        ) : (
          <>
            <span className="muted">Was this helpful?</span>
            <button className="btn small" onClick={() => { actions.rateArticle(a.id, true); setVoted(true); }}>Yes</button>
            <button className="btn small" onClick={() => { actions.rateArticle(a.id, false); setVoted(true); }}>No</button>
          </>
        )}
        <span className="grow" />
        {a.audience === "public" && !a.draft && <button className="btn small" onClick={copy}>{copied ? "Link copied" : "Copy customer link"}</button>}
        {canEditArticles(me) && <Link className="btn small" to={`/tickets/help/${a.id}/edit`}>Edit</Link>}
        {can(me, "tickets.manage") && (
          <button
            className="btn small danger"
            onClick={async () => {
              if (confirm(`Delete “${a.title}”? This can't be undone.`)) {
                await actions.deleteArticle(a.id);
                nav("/tickets/help");
              }
            }}
          >
            Delete
          </button>
        )}
      </div>
      <p className="muted small">Public articles go live at cricsynthesis.in/help once the site is connected; for now the link is a placeholder.</p>
    </div>
  );
}

export function HelpEdit() {
  const { articleId } = useParams();
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const existing = articleId ? d.articles.find((x) => x.id === articleId) : undefined;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [tags, setTags] = useState(existing?.tags.join(", ") ?? "");
  const [queue, setQueue] = useState<Queue | "">(existing?.queue ?? "support");
  const [audience, setAudience] = useState<ArticleAudience>(existing?.audience ?? "public");
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!canEditArticles(me)) return <div className="card empty"><h2>No access</h2><p>Only support staff and managers can edit help articles.</p></div>;
  if (articleId && !existing) return <div className="card empty"><h2>Article not found</h2></div>;

  const save = async (draft: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const a: Article = await actions.saveArticle({
        id: existing?.id,
        title,
        body,
        tags: tags.split(","),
        queue: queue || undefined,
        audience,
        draft,
      });
      nav(`/tickets/help/${a.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
      setBusy(false);
    }
  };

  return (
    <div className="article-page">
      <Link to={existing ? `/tickets/help/${existing.id}` : "/tickets/help"} className="back-link">‹ {existing ? "Back to the article" : "Help articles"}</Link>
      <div className="card">
        <h1 className="h-card">{existing ? "Edit article" : "New article"}</h1>
        <div className="field">
          <label htmlFor="ha-title">Title</label>
          <input id="ha-title" className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Write it as the question or task, e.g. Fixing 401 errors" />
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="ha-aud">Who can read it</label>
            <select id="ha-aud" className="input" value={audience} onChange={(e) => setAudience(e.target.value as ArticleAudience)}>
              <option value="public">Customers and staff</option>
              <option value="internal">Staff only</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="ha-queue">Queue</label>
            <select id="ha-queue" className="input" value={queue} onChange={(e) => setQueue(e.target.value as Queue | "")}>
              <option value="">Any</option>
              {(Object.keys(QUEUE_LABEL) as Queue[]).map((k) => <option key={k} value={k}>{QUEUE_LABEL[k]}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ha-tags">Tags</label>
            <input id="ha-tags" className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="api-keys, billing" />
          </div>
        </div>
        <div className="field">
          <div className="row-gap">
            <label htmlFor="ha-body">Article</label>
            <span className="grow" />
            <button className="link-btn" onClick={() => setPreview((x) => !x)}>{preview ? "Edit" : "Preview"}</button>
          </div>
          {preview ? (
            <div className="msg-text preview-box">{renderMarkup(body, { people: d.people, mentions: [], meId: me.id })}</div>
          ) : (
            <textarea id="ha-body" className="input" rows={14} value={body} onChange={(e) => setBody(e.target.value)} />
          )}
          <span className="muted small">**bold**, *italic*, `code`, lists starting with - or 1., and links.</span>
        </div>
        {error && <p className="err small">{error}</p>}
        <div className="dialog-actions">
          <button className="btn" disabled={busy} onClick={() => save(true)}>Save as draft</button>
          <button className="btn primary" disabled={busy} onClick={() => save(false)}>Publish</button>
        </div>
      </div>
    </div>
  );
}
