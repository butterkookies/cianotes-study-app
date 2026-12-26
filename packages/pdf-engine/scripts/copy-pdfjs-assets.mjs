import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolves the installed `pdfjs-dist` package and mirrors its worker, CMaps,
 * and standard font files into `apps/web/public/assets/pdfjs/` (gitignored).
 * Idempotent: safe to re-run on every build.
 */
function copyPdfjsAssets() {
  const pdfjsPackageJsonPath = require.resolve('pdfjs-dist/package.json');
  const pdfjsRoot = path.dirname(pdfjsPackageJsonPath);

  const workerSrc = path.join(pdfjsRoot, 'build', 'pdf.worker.min.mjs');
  const cmapsSrc = path.join(pdfjsRoot, 'cmaps');
  const standardFontsSrc = path.join(pdfjsRoot, 'standard_fonts');

  for (const requiredPath of [workerSrc, cmapsSrc, standardFontsSrc]) {
    if (!fs.existsSync(requiredPath)) {
      throw new Error(`Missing required pdfjs-dist asset: ${requiredPath}`);
    }
  }

  const targetRoot = path.resolve(scriptDir, '../../../apps/web/public/assets/pdfjs');
  const workerDest = path.join(targetRoot, 'pdf.worker.min.mjs');
  const cmapsDest = path.join(targetRoot, 'cmaps');
  const standardFontsDest = path.join(targetRoot, 'standard_fonts');

  fs.mkdirSync(targetRoot, { recursive: true });
  fs.copyFileSync(workerSrc, workerDest);

  fs.rmSync(cmapsDest, { recursive: true, force: true });
  fs.mkdirSync(cmapsDest, { recursive: true });
  fs.cpSync(cmapsSrc, cmapsDest, { recursive: true, force: true });

  fs.rmSync(standardFontsDest, { recursive: true, force: true });
  fs.mkdirSync(standardFontsDest, { recursive: true });
  fs.cpSync(standardFontsSrc, standardFontsDest, { recursive: true, force: true });

  const workerBytes = fs.statSync(workerDest).size;
  const cmapsCount = fs.readdirSync(cmapsDest).length;
  const standardFontsCount = fs.readdirSync(standardFontsDest).length;

  console.log(
    `Copied pdfjs-dist assets -> ${path.relative(process.cwd(), targetRoot)} ` +
      `(worker=${workerBytes}B, cmaps=${cmapsCount}, standard_fonts=${standardFontsCount})`,
  );
}

copyPdfjsAssets();
