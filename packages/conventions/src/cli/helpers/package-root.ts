import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME = '@mote-js/conventions';

/**
 * Walks up from a module of the built CLI to the `@mote-js/conventions` package that owns it, so shipped
 * assets (`agents/RULES.md`, `markdownlint.jsonc`) are read from the installed package and never from the
 * host repository. Bundling collapses every `src/cli` module into `build/cli.js`, so a fixed number of `..`
 * segments cannot be trusted; only a manifest match can.
 * @param fromUrl The caller's own `import.meta.url`.
 * @returns Absolute path to the package root.
 */
function findPackageRoot(fromUrl: string): string {
  let dir = path.dirname(fileURLToPath(fromUrl));

  for (;;) {
    const pkgPath = path.join(dir, 'package.json');

    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: string };

      if (pkg.name === PACKAGE_NAME) {
        return dir;
      }
    }

    const parent = path.dirname(dir);

    if (parent === dir) {
      throw new Error(`${PACKAGE_NAME} package root not found`);
    }

    dir = parent;
  }
}

export { findPackageRoot };
