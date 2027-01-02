import { useStore } from "../store";

export function SettingsPage() {
  const { theme, toggleTheme } = useStore();
  const isLight = theme === "light";
  return (
    <main className="stack narrow">
      <h1>Settings</h1>
      <section className="panel stack">
        <h3>Appearance</h3>
        <p>Current theme: {isLight ? "Light" : "Dark"}</p>
        <button type="button" className="primary" onClick={toggleTheme}>
          {isLight ? "Switch to Dark" : "Switch to Light"}
        </button>
      </section>
    </main>
  );
}
