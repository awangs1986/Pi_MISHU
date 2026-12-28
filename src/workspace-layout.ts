import { realpath } from "node:fs/promises";
import { isAbsolute, relative } from "node:path";

export interface MishuWorkspaceLayout {
  developmentRoot: string;
  runtimeRoot: string;
  qaFixtureRoot: string;
  gitRemote: string;
  canonicalBranch: string;
}

export const DEFAULT_MISHU_WORKSPACE_LAYOUT: MishuWorkspaceLayout = {
  developmentRoot: "/home/example/mishu-dev",
  runtimeRoot: "/home/example/mishu-runtime",
  qaFixtureRoot: "/home/example/mishu-qa",
  gitRemote: "https://example.invalid/mishu.git",
  canonicalBranch: "main",
};

export function validateWorkspaceLayout(layout: MishuWorkspaceLayout): void {
  const roots = [layout.developmentRoot, layout.runtimeRoot, layout.qaFixtureRoot];
  if (roots.some((root) => !isAbsolute(root))) throw new Error("Mishu workspace roots must be absolute");
  for (let i = 0; i < roots.length; i++) for (let j = i + 1; j < roots.length; j++) {
    const a = relative(roots[i]!, roots[j]!); const b = relative(roots[j]!, roots[i]!);
    if (a === "" || b === "" || (!a.startsWith("..") && !isAbsolute(a)) || (!b.startsWith("..") && !isAbsolute(b))) throw new Error("Mishu workspace roots must not overlap");
  }
  if (layout.canonicalBranch.trim() === "" || !/^https?:\/\//u.test(layout.gitRemote)) throw new Error("Invalid Mishu git layout");
}

export async function resolveWorkspaceRoot(path: string): Promise<string> { return realpath(path); }
