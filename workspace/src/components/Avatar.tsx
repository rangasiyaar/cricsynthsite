import type { Person } from "../data/types";
import { initials } from "../lib/format";

const PRESENCE_LABEL = { online: "online", away: "away", offline: "offline" } as const;

export function Avatar({ person, size = 36, presence = false }: { person: Pick<Person, "name" | "presence">; size?: number; presence?: boolean }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden={!presence}>
      {initials(person.name)}
      {presence && <span className={`presence ${person.presence}`} role="img" aria-label={PRESENCE_LABEL[person.presence]} />}
    </span>
  );
}
