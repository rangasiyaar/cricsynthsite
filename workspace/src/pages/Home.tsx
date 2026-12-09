import { Link } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { useData, useMe } from "../data/store";
import { greeting, longDate } from "../lib/format";

export function Home() {
  const data = useData();
  const me = useMe()!;
  const team = data.teams.find((t) => t.id === me.teamId);
  const teammates = data.people.filter((p) => p.id !== me.id && (p.teamId === me.teamId || p.managerId === me.id));
  const online = data.people.filter((p) => p.presence === "online" && p.id !== me.id);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {greeting()}, {me.first}
          </h1>
          <p>{longDate(new Date())}</p>
        </div>
      </div>

      <div className="grid home-grid">
        <section className="card" aria-labelledby="h-team">
          <h2 id="h-team">Your team · {team?.name}</h2>
          {teammates.length === 0 && <p className="muted">No one else on this team yet.</p>}
          <ul className="plain-list">
            {teammates.map((p) => (
              <li key={p.id}>
                <Link to={`/people/${p.id}`} className="row-link">
                  <Avatar person={p} presence />
                  <span className="grow">
                    <span className="strong">{p.name}</span>
                    <span className="muted small d-block">{p.status ?? p.title}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="card" aria-labelledby="h-online">
          <h2 id="h-online">Online now · {online.length}</h2>
          <div className="avatar-cloud">
            {online.map((p) => (
              <Link key={p.id} to={`/people/${p.id}`} title={`${p.name}, ${p.title}`} aria-label={`${p.name}, online`}>
                <Avatar person={p} size={44} presence />
              </Link>
            ))}
          </div>
        </section>

        <section className="card" aria-labelledby="h-next">
          <h2 id="h-next">Being built</h2>
          <p className="muted" style={{ margin: 0 }}>
            Chat and announcements, tickets, leave and the people directory, an approvals inbox and in-app meetings arrive over the next stages.
            This home page then fills with what needs you today.
          </p>
        </section>
      </div>
    </>
  );
}
