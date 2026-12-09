import { useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { useData } from "../../data/store";
import { awayOn, todayISO } from "../../lib/leave";

export function Directory() {
  const d = useData();
  const [q, setQ] = useState("");
  const [team, setTeam] = useState("");
  const today = todayISO();
  const away = new Set(awayOn(today, d.leave).map((r) => r.personId));
  const list = d.people
    .filter((p) => !p.deactivated && (!team || p.teamId === team) && (!q || `${p.name} ${p.title} ${p.location} ${p.email}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>People</h1>
          <p>
            {d.people.filter((p) => !p.deactivated).length} people in {d.teams.length} teams · {away.size} away today
          </p>
        </div>
      </div>
      <div className="filters people-filters">
        <input className="input" type="search" placeholder="Search by name, role, city or email" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">All teams</option>
          {d.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      {list.length === 0 ? (
        <div className="card empty"><h2>No one matches</h2><p>Try a different name or team.</p></div>
      ) : (
        <ul className="people-grid">
          {list.map((p) => (
            <li key={p.id}>
              <Link to={`/people/${p.id}`} className="person-card">
                <Avatar person={p} size={52} presence />
                <span className="grow">
                  <span className="strong d-block">{p.name}</span>
                  <span className="muted small d-block">{p.title}</span>
                  <span className="muted small d-block">{d.teams.find((t) => t.id === p.teamId)?.name} · {p.location}</span>
                  {away.has(p.id) ? <span className="chip warn" style={{ marginTop: 6 }}>On leave today</span> : p.status ? <span className="chip" style={{ marginTop: 6 }}>{p.status}</span> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
