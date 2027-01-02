import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { PROJECT_COLORS } from "../lib/labels";
import { projectPath } from "../lib/tasks";
import { useStore } from "../store";

export function NewProjectForm() {
  const { createProject } = useStore();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(PROJECT_COLORS[0]!.value);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim() === "") return;
    const project = createProject({ name: name.trim(), description: description.trim(), color });
    navigate(projectPath(project.id));
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <h3>New project</h3>
      <input
        id="project-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Project name"
        aria-label="Project name"
      />
      <textarea
        id="project-description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="What is this project about?"
        aria-label="Project description"
        rows={2}
      />
      <div className="row">
        <label htmlFor="project-color">Color</label>
        <select id="project-color" value={color} onChange={(e) => setColor(e.target.value)}>
          {PROJECT_COLORS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="primary">
        Create project
      </button>
    </form>
  );
}
