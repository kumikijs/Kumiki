import { Link } from "react-router";
import { useStore } from "../store";

export function NavBar() {
  const { storageError } = useStore();
  return (
    <nav className="navbar">
      <Link to="/" className="brand">
        Project Board
      </Link>
      {storageError !== null && (
        <span className="small tone-danger">Storage problem: {storageError}</span>
      )}
      <div className="row">
        <Link to="/">Projects</Link>
        <Link to="/settings">Settings</Link>
      </div>
    </nav>
  );
}
