import { useState } from "react";
import { Avatar } from "../components/Avatar";
import { Lockup } from "../components/Lockup";
import { actions, useData } from "../data/store";
import { ROLE_LABEL, primaryRole } from "../lib/permissions";

// Sample accounts that show each role. Real sign-in (Google, through Firebase) is wired later.
const SHOWCASE = ["meera", "arjun", "vikram", "rohan", "priya"];

export function SignIn() {
  const data = useData();
  const [busy, setBusy] = useState<string | null>(null);
  const people = SHOWCASE.map((id) => data.people.find((p) => p.id === id)!).filter((p) => p && !p.deactivated);

  return (
    <div className="signin">
      <div className="panel">
        <Lockup />
        <h1>Sign in</h1>
        <p>The CricSynthesis team's chat, tickets, leave and meetings, in one place.</p>
        <button className="btn block" disabled title="Google sign-in is connected when the servers are wired">
          Continue with Google
        </button>
        <div className="divider">or use a sample account</div>
        <div className="people">
          {people.map((p) => (
            <button
              key={p.id}
              className="person"
              disabled={busy !== null}
              onClick={async () => {
                setBusy(p.id);
                await actions.signIn(p.id);
              }}
            >
              <Avatar person={p} size={40} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 600 }}>{p.name}</span>
                <span className="muted small">
                  {p.title} · {ROLE_LABEL[primaryRole(p)]}
                </span>
              </span>
              {busy === p.id && <span className="muted small">Signing in…</span>}
            </button>
          ))}
        </div>
        <p className="note">This is a preview with sample data. Nothing you do here leaves this browser.</p>
      </div>
    </div>
  );
}
