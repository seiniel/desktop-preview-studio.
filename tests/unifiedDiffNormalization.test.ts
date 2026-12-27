import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeUnifiedDiffHunkCounts } from '../server/geminiClient.ts';

test('recalcula contadores de hunks de creación sin modificar el contenido', () => {
  const diff = [
    '--- /dev/null',
    '+++ b/styles.css',
    '@@ -0,0 +1,38 @@',
    '+.hero {',
    '+  display: grid;',
    '+  min-height: 100vh;',
    '+  place-items: center;',
    '+}',
    '+',
    '+.hero h1 { font-size: clamp(2rem, 5vw, 4rem); }',
  ].join('\n');

  const normalized = normalizeUnifiedDiffHunkCounts(diff);
  assert.match(normalized, /@@ -0,0 \+1,9 @@/);
  assert.ok(normalized.endsWith('+.hero h1 { font-size: clamp(2rem, 5vw, 4rem); }'));
  assert.equal(normalized.split('\n').length, diff.split('\n').length);
});

test('recalcula ambos lados de un hunk de modificación y conserva varios hunks', () => {
  const diff = [
    '--- a/index.html',
    '+++ b/index.html',
    '@@ -10,99 +10,99 @@ sección',
    ' <body>',
    '-  <h1>Anterior</h1>',
    '+  <h1>Nuevo</h1>',
    '+  <p>Subtítulo</p>',
    '@@ -40,80 +41,80 @@',
    ' </main>',
    '+<footer>Pie</footer>',
  ].join('\n');

  const normalized = normalizeUnifiedDiffHunkCounts(diff);
  assert.match(normalized, /@@ -10,2 \+10,3 @@ sección/);
  assert.match(normalized, /@@ -40 \+41,2 @@/);
});

test('no altera texto de archivos ni cabeceras que no son hunks', () => {
  const diff = [
    '--- a/index.html',
    '+++ b/index.html',
    'texto normal que debe seguir siendo inválido',
  ].join('\n');

  assert.equal(normalizeUnifiedDiffHunkCounts(diff), diff);
});
