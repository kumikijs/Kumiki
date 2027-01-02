import {
  type Expr,
  isTileExpr,
  type Pos,
  type Program,
  type TileExpr,
  writtenProp,
} from "./ast.ts";

/** A file that a page shows, by the URL that the program writes out for it. */
export type WrittenFile = { readonly url: string; readonly pos: Pos };

/** The props that name a file, of the builtins that have one. */
const FILE_PROPS: Readonly<Record<string, string>> = {
  image: "src",
  video: "src",
  page: "og-image",
};

/** The fields of `app.meta` that do. No other clause of an `app` has a field of their names. */
const FILE_FIELDS: readonly string[] = ["favicon", "og-image"];

/** Each file that `program` names by a URL it writes out, where it first does. */
export function writtenFiles({ defs }: Program): readonly WrittenFile[] {
  const found = new Map<string, WrittenFile>();
  const add = (value: Expr | undefined): void => {
    switch (value?.kind) {
      case "Str":
        if (!found.has(value.value)) found.set(value.value, { url: value.value, pos: value.pos });
        return;
      case "IfExpr":
        add(value.consequent);
        add(value.alternate);
        return;
      case "MatchExpr":
        for (const arm of value.arms) add(arm.body);
        return;
      case "LetIn":
        add(value.body);
    }
  };
  const visit = (tile: TileExpr): void => {
    switch (tile.kind) {
      case "TileCall": {
        const prop = Object.hasOwn(FILE_PROPS, tile.name) ? FILE_PROPS[tile.name] : undefined;
        if (prop !== undefined) add(writtenProp(tile, prop)?.value);
        for (const { value } of tile.args) if (isTileExpr(value)) visit(value);
        return;
      }
      case "TileFor":
      case "TileWhen":
        visit(tile.body);
        return;
      case "TileIf":
        visit(tile.consequent);
        visit(tile.alternate);
        return;
      case "TileMatch":
        for (const arm of tile.arms) visit(arm.body);
    }
  };
  for (const def of defs) {
    if (def.kind === "TileDef") visit(def.body);
    if (def.kind !== "AppDef") continue;
    for (const source of def.configSources ?? []) {
      if (source.kind !== "RecordLit") continue;
      for (const { name, value } of source.fields) if (FILE_FIELDS.includes(name)) add(value);
    }
  }
  return [...found.values()];
}
