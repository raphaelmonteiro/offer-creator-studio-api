#!/usr/bin/env node
// Copia os .sql de src/ para dist/, mantendo o caminho relativo.
// O `nest build` (CLI 10.4.9) não copia os assets listados em nest-cli.json:
// sem isso, o SQL do pgvector (gallery) e o do EAN não chegam ao dist e
// o boot da produção loga "ENOENT ... 001_pgvector_setup.sql".
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const DIST = path.join(__dirname, '..', 'dist');

function walk(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else if (entry.isFile() && entry.name.endsWith('.sql')) found.push(full);
  }
  return found;
}

const files = walk(SRC);
for (const file of files) {
  const target = path.join(DIST, path.relative(SRC, file));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(file, target);
}
console.log(`copy-build-assets: ${files.length} arquivo(s) .sql copiado(s) para dist/`);
