// A written match preview (server-rendered): the blog article layout, filled from lib/preview.ts.
import Link from "next/link";
import { Byline } from "@/components/Byline";
import ArticleLock from "@/components/ArticleLock";
import CardLock from "@/components/CardLock";
import ProFantasyTeam from "@/components/ProFantasyTeam";
import FantasyPitch from "@/components/FantasyPitch";
import { PREVIEW_AUTHOR, lockedParts, type Article, type Block } from "@/lib/preview";
import { SITE } from "@/lib/seo";
import { ldJson } from "@/lib/ld";

/** **bold** and [text](href) inside a paragraph. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return <>{parts.map((s, i) => {
    if (s.startsWith("**")) return <b key={i}>{s.slice(2, -2)}</b>;
    const m = s.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    return m ? <Link key={i} href={m[2]}>{m[1]}</Link> : s;
  })}</>;
}

function BlockView({ b, id, open, with: next }: { b: Block; id: string; open: boolean; with?: Block }) {
  if ("p" in b) return <p><Rich text={b.p} /></p>;
  if ("list" in b) return b.ordered ? <ol>{b.list.map((x, i) => <li key={i}><Rich text={x} /></li>)}</ol>
    : <ul>{b.list.map((x, i) => <li key={i}><Rich text={x} /></li>)}</ul>;
  if ("table" in b) return (
    <div className="post-table"><table>
      {b.table.head.some(Boolean) && <thead><tr>{b.table.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>}
      <tbody>{b.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}><Rich text={c} /></td>)}</tr>)}</tbody>
    </table></div>);
  if ("pitch" in b && b.pitch.masked) {
    // before the match: the built page has only the masked team; Pro accounts load the real one in the browser
    return <div style={{ margin: "18px 0" }}><ProFantasyTeam matchId={id} masked={{ pitch: b, table: next && "table" in next ? next : null }} /></div>;
  }
  if ("pitch" in b) {
    const card = (
      <FantasyPitch players={b.pitch.players} captain={b.pitch.captain} vice={b.pitch.vice} short={b.pitch.short} total={b.pitch.total} match={b.pitch.match}
                    note={b.pitch.xis ? "Projected points (C 2×, VC 1.5×) with the playing XIs." : "Projected points (C 2×, VC 1.5×) with probable XIs: check them at the toss."} />
    );
    // the team card is Pro until the match is played (the rest of the article stays open to everyone); the team's table
    // right after it is the same team in rows, so it sits under the same lock
    const team = <>{card}{next && <BlockView b={next} id={id} open={open} />}</>;
    return <div style={{ margin: "18px 0" }}>{open ? team : <CardLock matchId={id}>{team}</CardLock>}</div>;
  }
  if ("stats" in b) return <div className="post-stats">{b.stats.map((s) => <div key={s.label}><b>{s.big}</b><span>{s.label}</span></div>)}</div>;
  return <p className="pv-links">{b.links.map((l) => <Link key={l.href + l.label} href={l.href}>{l.label} →</Link>)}</p>;
}

export default function PreviewArticle({ a, ld, home = ["Match previews", "/previews/"] }: { a: Article; ld: object[]; home?: [string, string] }) {
  const updated = new Date(a.updated);
  // open: the first two sections, "Explore this match" and the FAQ; locked for signed-out visitors until the match is
  // played: everything in between (lockedParts in lib/preview.ts, which the structured data marks as gated)
  const { head, locked, tail } = lockedParts(a);
  const section = (s: Article["sections"][number]) => (
    <section key={s.id}>
      <h2 id={s.id}>{s.heading}</h2>
      {s.blocks.map((b, i) => {
        const prev = s.blocks[i - 1], next = s.blocks[i + 1];
        if ("table" in b && prev && "pitch" in prev) return null;   // drawn with the team card, under its lock
        return <BlockView key={i} b={b} id={a.id} open={!!a.played} with={"pitch" in b && next && "table" in next ? next : undefined} />;
      })}
    </section>
  );
  return (
    <article className="page-head blog post wide">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <div style={{ maxWidth: 820 }}>
        <p className="cs-eyebrow"><Link href={home[1]}>{home[0]}</Link>{a.series ? ` · ${a.series}` : ""}</p>
        <h1 className="post-title">{a.h1}</h1>
        <p className="post-standfirst">{a.standfirst}</p>
        <Byline name={PREVIEW_AUTHOR.name} role={PREVIEW_AUTHOR.role} date={a.date} minutes={a.minutes} url={`${SITE}${a.path}`} title={a.title} />
        {a.played && <p className="notice" style={{ marginTop: 16 }}>This match has been played. This was our pre-match
          {a.path.startsWith("/fantasy/") ? " fantasy prediction" : " preview"}, kept as it was.{" "}
          {a.result ? <Link href={`/results/${encodeURIComponent(a.id)}/`}>See what happened against our forecast →</Link>
            : <Link href={`/match/${encodeURIComponent(a.id)}/`}>Open the match centre →</Link>}</p>}
        <p className="small muted pv-status" style={{ marginTop: 8 }}>
          <span className={`tag ${a.xis ? "status-xis" : ""}`}>{a.xis ? "Playing XIs confirmed" : "Probable XIs"}</span>
          Updated {updated.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} IST
        </p>
      </div>
      <div className="post-layout">
        <div className="post-body">
          <div className="keypoints"><h2>Key points</h2><ul>{a.keypoints.map((k) => <li key={k}>{k}</li>)}</ul></div>
          {a.siblings?.length ? <p className="pv-links pv-siblings"><span className="muted">Also for this match:</span>
            {a.siblings.map((l) => <Link key={l.href} href={l.href}>{l.label} →</Link>)}</p> : null}
          {head.map(section)}
          {locked.length > 0 && (a.played ? locked.map(section)
            : <ArticleLock matchId={a.id} fantasy={a.path.startsWith("/fantasy/")}>{locked.map(section)}</ArticleLock>)}
          {tail.map(section)}
          <h2 id="faq">Questions people ask</h2>
          {a.faq.map((f) => <div key={f.q} className="post-faq"><h3>{f.q}</h3><p>{f.a}</p></div>)}
          <div className="post-author">
            <p><b>{PREVIEW_AUTHOR.name}</b> · {PREVIEW_AUTHOR.role}</p>
            <p>Written from our simulation of the match: every ball played out many times over, using both sides&apos; XIs, the ground and recent form. They are projections, not certainties.</p>
          </div>
        </div>
        <nav className="post-toc" aria-label="In this article">
          <p>In this article</p>
          {a.sections.map((s) => <a key={s.id} href={`#${s.id}`}>{s.heading}</a>)}
          <a href="#faq">Questions people ask</a>
        </nav>
      </div>
    </article>
  );
}
