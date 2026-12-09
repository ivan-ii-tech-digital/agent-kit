// `command -v` and `[ -x ]` for the repo's own Node tooling.
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

/** True when path is an executable file or folder entry (what `[ -x path ]` tests). */
export function isExecutable(path: string): boolean {
  try { accessSync(path, constants.X_OK); return true; } catch { return false; }
}

/** The first PATH entry holding an executable `name`, else undefined. */
export function which(name: string): string | undefined {
  for (const d of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) if (isExecutable(join(d, name))) return join(d, name);
  return undefined;
}
