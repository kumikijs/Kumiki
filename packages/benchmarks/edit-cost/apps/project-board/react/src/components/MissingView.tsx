import { Link } from "react-router";

export function MissingView() {
  return (
    <main className="stack">
      <h2>Not found</h2>
      <p className="tone-muted">This item does not exist or was deleted.</p>
      <Link to="/">Back to projects</Link>
    </main>
  );
}
