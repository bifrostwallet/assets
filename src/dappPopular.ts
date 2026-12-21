import * as fs from "node:fs";
import * as path from "node:path";

/** Directory slugs under data/dapps. Files such as popular.json are ignored. */
export function listDappSlugs(root = process.cwd()): string[] {
  const dir = path.join(root, "data", "dapps");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export const POPULAR_DAPPS_MAX = 10;

export function popularDappsPath(root = process.cwd()): string {
  return path.join(root, "data", "dapps", "popular.json");
}

export function readPopularDapps(root = process.cwd()): unknown {
  return JSON.parse(fs.readFileSync(popularDappsPath(root), "utf8"));
}

/** Drop a slug from popular.json. Returns whether it was listed there. */
export function removePopularDapp(slug: string, root = process.cwd()): boolean {
  const popular = readPopularDapps(root);
  if (!Array.isArray(popular) || !popular.includes(slug)) {
    return false;
  }
  const kept = popular.filter((entry) => entry !== slug);
  fs.writeFileSync(popularDappsPath(root), `${JSON.stringify(kept)}\n`);
  return true;
}

/** Errors for popular.json: dapp slugs in shown order, at most POPULAR_DAPPS_MAX, none repeated. */
export function popularDappErrors(popular: unknown, slugs: readonly string[]): string[] {
  if (!Array.isArray(popular)) {
    return ["popular.json must be an array"];
  }
  const errors: string[] = [];
  if (popular.length > POPULAR_DAPPS_MAX) {
    errors.push(`popular.json lists ${popular.length} dapps, at most ${POPULAR_DAPPS_MAX}`);
  }
  const knownSlugs = new Set(slugs);
  const seen = new Set<string>();
  for (const slug of popular) {
    if (typeof slug !== "string" || slug.length === 0) {
      errors.push("popular.json has a non-string slug");
      continue;
    }
    if (seen.has(slug)) errors.push(`slug ${slug} repeats in popular.json`);
    seen.add(slug);
    if (!knownSlugs.has(slug)) errors.push(`slug ${slug} in popular.json does not exist`);
  }
  return errors;
}
