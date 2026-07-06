/*
 * Post-build fixer: rewrite bare relative imports in the ESM build so Node's
 * ESM loader can resolve them (it requires explicit .js extensions).
 */
const fs = require('fs');
const path = require('path');

const ESM_DIR = path.join(__dirname, '..', 'dist', 'esm');

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile() && full.endsWith('.js')) {
      rewriteFile(full);
    }
  }
}

function rewriteFile(file) {
  let src = fs.readFileSync(file, 'utf8');
  const original = src;

  src = src.replace(
    /(import\s+[^'"]+from\s+['"])(\.[^'"]+)(['"])/g,
    addExt,
  );
  src = src.replace(/(export\s+[^'"]+from\s+['"])(\.[^'"]+)(['"])/g, addExt);
  src = src.replace(
    /(import\s*\(\s*['"])(\.[^'"]+)(['"]\s*\))/g,
    addExt,
  );

  if (src !== original) {
    fs.writeFileSync(file, src);
  }

  writePackageJsonMarker(file);
}

function addExt(_match, pre, spec, post) {
  if (/\.(js|mjs|cjs|json)$/.test(spec)) return pre + spec + post;
  return pre + spec + '.js' + post;
}

function writePackageJsonMarker(file) {
  const dir = path.dirname(file);
  const marker = path.join(dir, 'package.json');
  if (!fs.existsSync(marker)) {
    fs.writeFileSync(marker, JSON.stringify({ type: 'module' }, null, 2));
  }
}

if (!fs.existsSync(ESM_DIR)) {
  console.warn('[fix-esm-extensions] dist/esm not found; skipping');
  process.exit(0);
}

walk(ESM_DIR);
console.log('[fix-esm-extensions] rewrote import paths in dist/esm');
