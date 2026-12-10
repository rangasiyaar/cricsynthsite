import { useMemo, useState } from "react";
import { useData, useMe } from "../../data/store";
import { deskReport, ticketsCsv } from "../../lib/desk";
import { can } from "../../lib/permissions";
import { QUEUE_LABEL, duration } from "../../lib/tickets";
import { Avatar } from "../../components/Avatar";
import { DeskNav } from "./DeskNav";

const RANGES = [7, 14, 30];

export function Reports() {
  const d = useData();
  const me = useMe()!;
  const [days, setDays] = useState(14);
  const [now] = useState(() => new Date());
  const r = useMemo(() => deskReport(d.tickets, d.people, days, now), [d.tickets, d.people, days, now]);

  if (!can(me, "tickets.manage")) {
    return (
      <>
        <DeskNav />
        <div className="card empty"><h2>No access</h2><p>Reports are for managers.</p></div>
      </>
    );
  }

  const download = () => {
    const blob = new Blob([ticketsCsv(d.tickets.filter((t) => !t.mergedInto), d.people)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tickets-${now.toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const pctText = (v: number | null) => (v === null ? "No data" : `${v}%`);
  return (
    <>
      <DeskNav />
      <div className="page-head">
        <div>
          <h1>Service desk reports</h1>
          <p>Last {days} days, India time. Merged duplicates are left out.</p>
        </div>
        <div className="row-gap wrap">
          <div className="seg" role="radiogroup" aria-label="Period" style={{ marginBottom: 0 }}>
            {RANGES.map((n) => (
              <button key={n} role="radio" aria-checked={days === n} className={days === n ? "on" : ""} onClick={() => setDays(n)}>{n} days</button>
            ))}
          </div>
          <button className="btn" onClick={download}>Download CSV</button>
        </div>
      </div>

      <div className="stats report-stats">
        <Stat label="Created" value={String(r.created)} />
        <Stat label="Resolved" value={String(r.resolved)} />
        <Stat label="Open now" value={String(r.backlog)} />
        <Stat label="First replies on time" value={pctText(r.firstReplyMet)} note={r.medianFirstReply !== null ? `Typical reply in ${duration(r.medianFirstReply)}` : undefined} />
        <Stat label="Resolved on time" value={pctText(r.resolveMet)} note={r.medianResolve !== null ? `Typically in ${duration(r.medianResolve)}` : undefined} />
        <Stat label="Good ratings" value={pctText(r.rating)} note={`${r.ratings} rating${r.ratings === 1 ? "" : "s"}`} />
      </div>

      <section className="card">
        <DailyChart daily={r.daily} />
      </section>

      <div className="report-grid">
        <section className="card table-card">
          <h2 className="pad">By queue</h2>
          <table className="data">
            <thead><tr><th scope="col">Queue</th><th scope="col" className="num">Created</th><th scope="col" className="num">Open</th><th scope="col" className="num">Resolved</th><th scope="col" className="num">On time</th></tr></thead>
            <tbody>
              {r.byQueue.map((q) => (
                <tr key={q.queue}><td>{QUEUE_LABEL[q.queue]}</td><td className="num">{q.created}</td><td className="num">{q.open}</td><td className="num">{q.resolved}</td><td className="num">{pctText(q.met)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card table-card">
          <h2 className="pad">By person</h2>
          <table className="data">
            <thead><tr><th scope="col">Owner</th><th scope="col" className="num">Open</th><th scope="col" className="num">Resolved</th><th scope="col" className="num">On time</th><th scope="col" className="num">Good ratings</th></tr></thead>
            <tbody>
              {r.byAgent.map((a) => (
                <tr key={a.person.id}>
                  <td><span className="owner"><Avatar person={a.person} size={22} /> {a.person.name}</span></td>
                  <td className="num">{a.open}</td><td className="num">{a.resolved}</td><td className="num">{pctText(a.met)}</td><td className="num">{pctText(a.rating)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {r.tags.length > 0 && (
        <section className="card">
          <h2>Most common tags</h2>
          <div className="row-gap wrap">
            {r.tags.map((t) => <span key={t.tag} className="chip">#{t.tag} <b>{t.count}</b></span>)}
          </div>
        </section>
      )}
      <p className="muted small">The CSV leaves out customer email addresses.</p>
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {note && <span className="muted small">{note}</span>}
    </div>
  );
}

const SERIES = [
  { key: "created" as const, label: "Created", color: "var(--series-1)" },
  { key: "resolved" as const, label: "Resolved", color: "var(--series-2)" },
];

/** Tickets created and resolved per day: paired bars, hover for exact numbers, with a table view. */
function DailyChart({ daily }: { daily: { day: string; created: number; resolved: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 720, H = 220, padL = 28, padB = 24, padT = 8;
  const max = Math.max(2, ...daily.flatMap((x) => [x.created, x.resolved]));
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * Math.ceil(max / step);
  const slot = (W - padL) / daily.length;
  const bw = Math.max(3, Math.min(14, slot / 2 - 3));
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / top);
  const label = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  const every = Math.ceil(daily.length / 7);

  return (
    <div className="chart">
      <div className="row-gap wrap chart-head">
        <h2>Tickets created and resolved per day</h2>
        <span className="grow" />
        <ul className="legend" aria-label="Legend">
          {SERIES.map((s) => <li key={s.key}><span className="swatch" style={{ background: s.color }} />{s.label}</li>)}
        </ul>
        <button className="link-btn" onClick={() => setTable((x) => !x)}>{table ? "Show chart" : "Show table"}</button>
      </div>
      {table ? (
        <table className="data">
          <thead><tr><th scope="col">Day</th><th scope="col" className="num">Created</th><th scope="col" className="num">Resolved</th></tr></thead>
          <tbody>{daily.map((x) => <tr key={x.day}><td>{label(x.day)}</td><td className="num">{x.created}</td><td className="num">{x.resolved}</td></tr>)}</tbody>
        </table>
      ) : (
        <div className="chart-wrap">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Bar chart of tickets created and resolved each day over the last ${daily.length} days`} onMouseLeave={() => setHover(null)}>
            {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => (
              <g key={v}>
                <line x1={padL} x2={W} y1={y(v)} y2={y(v)} className="grid" />
                <text x={padL - 6} y={y(v) + 4} className="axis" textAnchor="end">{v}</text>
              </g>
            ))}
            {daily.map((x, i) => {
              const cx = padL + slot * i + slot / 2;
              return (
                <g key={x.day}>
                  {hover === i && <rect x={cx - slot / 2} y={padT} width={slot} height={H - padT - padB} className="hover-band" />}
                  {SERIES.map((s, j) => {
                    const v = x[s.key];
                    const bx = j === 0 ? cx - bw - 1 : cx + 1;
                    const h = y(0) - y(v);
                    return v > 0 ? <path key={s.key} d={barPath(bx, y(v), bw, h)} fill={s.color} /> : null;
                  })}
                  {(daily.length - 1 - i) % every === 0 && <text x={cx} y={H - 6} className="axis" textAnchor="middle">{label(x.day)}</text>}
                  <rect x={cx - slot / 2} y={0} width={slot} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={-1} />
                </g>
              );
            })}
          </svg>
          {hover !== null && (
            <div className="tooltip" style={{ left: `${((padL + slot * hover + slot / 2) / W) * 100}%` }} role="status">
              <b>{label(daily[hover].day)}</b>
              {SERIES.map((s) => (
                <span key={s.key}><span className="swatch" style={{ background: s.color }} />{s.label} {daily[hover][s.key]}</span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A bar with 4px rounded top corners, anchored square to the baseline. */
function barPath(x: number, top: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  const b = top + h;
  return `M${x},${b} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${b} Z`;
}
