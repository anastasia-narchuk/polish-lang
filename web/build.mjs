// Builds dist/index.html: one self-contained page (the artifact), from src/.
// A tiny bundler for this codebase's own style of ES modules: named imports and exports only,
// relative paths, no cycles. Usage: node web/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, 'src');
const order = [];
const seen = new Set();
const sources = new Map();

const IMPORT = /^import\s+(?:\{([^}]*)\}\s+from\s+)?'([^']+)';?$/gmu;

function load(file) {
  const id = relative(src, file);
  if (seen.has(id)) return;
  seen.add(id);
  let code = readFileSync(file, 'utf8');
  const deps = [];
  code = code.replace(IMPORT, (_, names, path) => {
    const dep = relative(src, normalize(join(dirname(file), path)));
    deps.push(join(src, dep));
    if (!names) return `__require(${JSON.stringify(dep)});`;
    const bindings = names.split(',').map((n) => n.trim()).filter(Boolean)
      .map((n) => n.replace(/^(\w+)\s+as\s+(\w+)$/u, '$1: $2')).join(', ');
    return `const { ${bindings} } = __require(${JSON.stringify(dep)});`;
  });
  const exported = [];
  code = code.replace(/^export\s+(async\s+function|function|const|let|class)\s+(\w+)/gmu, (_, kind, name) => {
    exported.push(name);
    return `${kind} ${name}`;
  });
  code = code.replace(/^export\s+\{([^}]*)\};?$/gmu, (_, names) => {
    exported.push(...names.split(',').map((n) => n.trim()).filter(Boolean));
    return '';
  });
  if (/^\s*(import|export)\s/mu.test(code)) throw new Error(`Unsupported import/export in ${id}`);
  for (const dep of deps) load(dep);
  sources.set(id, `${code}\nreturn { ${exported.join(', ')} };`);
  order.push(id);
}

load(join(src, 'main.js'));

const modules = order.map((id) => `${JSON.stringify(id)}: (__require) => {\n${sources.get(id)}\n}`).join(',\n');
const js = `const __defs = {\n${modules}\n};\nconst __cache = {};\nfunction __require(id) {\n  if (!(id in __cache)) __cache[id] = __defs[id](__require);\n  return __cache[id];\n}\n__require('main.js');\n`;
const css = readFileSync(join(src, 'app.css'), 'utf8');
const html = readFileSync(join(src, 'index.html'), 'utf8')
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => js.replaceAll('</script', '<\\/script'));

mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'index.html'), html);
console.log(`dist/index.html: ${(html.length / 1024).toFixed(0)} KB, ${order.length} modules`);
