import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import readline from 'node:readline';
import { createBracketedPasteProcessor } from '../paste-input.js';

test('bracketed paste se sustituye por un indicador y no envía sus saltos de línea', async () => {
  const input = new PassThrough();
  const rl = readline.createInterface({ input, terminal: false });
  const pastedBlocks = [];
  const processor = createBracketedPasteProcessor({
    write: (text) => input.write(text),
    onPaste: (text) => {
      pastedBlocks.push(text);
      const content = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
      const count = content ? content.split('\n').length : 0;
      input.write(`[${count} líneas pegadas]`);
    },
  });

  const answerPromise = new Promise((resolve) => rl.question('> ', resolve));
  processor.push('Resume esto: \u001b[20');
  processor.push('0~primera línea\nsegunda línea\u001b[201~ y añade contexto');
  processor.push('\r');

  assert.equal(await answerPromise, 'Resume esto: [2 líneas pegadas] y añade contexto');
  assert.deepEqual(pastedBlocks, ['primera línea\nsegunda línea']);
  rl.close();
  input.destroy();
});

test('un Escape normal no queda retenido como prefijo de marcador', async () => {
  let output = '';
  const processor = createBracketedPasteProcessor({ write: (text) => { output += text; }, onPaste() {} });
  processor.push('\u001b');
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(output, '\u001b');
  processor.end();
});

test('los marcadores incompletos y el texto normal se conservan entre fragmentos', () => {
  let output = '';
  const pasted = [];
  const processor = createBracketedPasteProcessor({
    write: (text) => { output += text; },
    onPaste: (text) => pasted.push(text),
  });
  processor.push('a\u001b[200');
  processor.push('~contenido\npegado\u001b[201');
  processor.push('~b');
  processor.end();

  assert.equal(output, 'ab');
  assert.deepEqual(pasted, ['contenido\npegado']);
});
