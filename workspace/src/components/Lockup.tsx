export function Lockup({ tag = "Workspace" }: { tag?: string }) {
  return (
    <span className="lockup" aria-label={`CricSynthesis ${tag}`}>
      <svg width="24" height="24" viewBox="0 0 48 48" fill="none" stroke="var(--accent)" strokeWidth="4" aria-hidden="true">
        <path d="M4 15L13 24L4 33" strokeLinecap="square" />
        <path d="M22 15V40M30 15V40M38 15V40M20 11H29M31 11H40" />
      </svg>
      <span className="word" aria-hidden="true">
        Cric<b>Synthesis</b>
      </span>
      <span className="tag" aria-hidden="true">
        {tag}
      </span>
    </span>
  );
}
