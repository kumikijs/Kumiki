import { NewProjectForm } from "../components/NewProjectForm";
import { ProjectCard } from "../components/ProjectCard";
import { newestFirst } from "../lib/tasks";
import { useStore } from "../store";

export function ProjectsPage() {
  const { projects } = useStore();
  const active = newestFirst(projects.filter((p) => !p.archived));
  const archived = newestFirst(projects.filter((p) => p.archived));
  return (
    <main className="stack">
      <header>
        <h1>Projects</h1>
        <p className="tone-muted">
          Organize work into projects, then track tasks on a list or a board.
        </p>
      </header>
      <NewProjectForm />
      {projects.length === 0 && <p className="tone-muted">No projects yet. Create one above.</p>}
      <div className="grid">
        {active.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>
      {archived.length > 0 && <h3>Archived</h3>}
      <div className="grid">
        {archived.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>
    </main>
  );
}
