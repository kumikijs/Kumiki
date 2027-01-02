import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <main className="stack">
      <h1>404</h1>
      <p className="tone-muted">Page not found</p>
      <Link to="/">Go to projects</Link>
    </main>
  );
}
