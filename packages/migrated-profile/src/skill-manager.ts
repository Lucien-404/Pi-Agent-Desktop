/** Known skill invocation/read guards. Skill prompt selection lives in prompt-manager. */

import { realpathSync } from "node:fs";
import { basename, relative, resolve, sep } from "node:path";
import type { Skill } from "@earendil-works/pi-coding-agent";

export class SkillManager {
  private allowedSkills: Set<string> | null = null;
  private loaded: Skill[] = [];

  setLoaded(skills: Skill[]): void { this.loaded = skills; }
  getLoaded(): Skill[] { return this.loaded; }
  isAllowed(name: string): boolean { return this.allowedSkills === null || this.allowedSkills.has(name); }

  /** Convenience guard, not a filesystem sandbox (bash can still read files). */
  deniedPath(path: string, cwd: string): boolean {
    const canonical = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
    const target = canonical(resolve(cwd, path.replace(/^@/, "")));
    return this.loaded.some((skill) => {
      if (this.isAllowed(skill.name)) return false;
      const file = canonical(skill.filePath);
      if (target === file) return true;
      if (basename(skill.filePath).toLowerCase() !== "skill.md") return false;
      const rel = relative(canonical(skill.baseDir), target);
      return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel));
    });
  }

  /** Set the allowed skill names, or `null` to lift the restriction. */
  setAllowed(names: string[] | null): void {
    this.allowedSkills = names === null ? null : new Set(names);
  }

}
