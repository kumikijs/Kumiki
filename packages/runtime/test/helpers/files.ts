/** A picked file as a file `input` hands it on: a fresh record around a new browser `File`. */
export function picked(body: string): { name: string; size: number; type: string; _file: File } {
  const file = new File([body], "a.txt", { type: "text/plain" });
  return { name: file.name, size: file.size, type: file.type, _file: file };
}
