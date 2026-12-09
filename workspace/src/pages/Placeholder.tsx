export function Placeholder({ title, stage, what }: { title: string; stage: number; what: string }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{title}</h1>
        </div>
      </div>
      <div className="card empty">
        <h2>Coming in stage {stage}</h2>
        <p>{what}</p>
      </div>
    </>
  );
}
