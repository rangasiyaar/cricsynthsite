import { Link } from "react-router-dom";

export function NotFound() {
  return (
    <div className="card empty">
      <h2>Page not found</h2>
      <p>
        That address doesn't match anything in the Workspace. <Link to="/">Go home</Link>
      </p>
    </div>
  );
}
