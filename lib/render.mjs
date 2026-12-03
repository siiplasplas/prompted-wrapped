// Injects the computed data into the story template. Safe against </script> and friends in prompt text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html');

export function render(D, template = fs.readFileSync(TEMPLATE, 'utf8')) {
  const payload = JSON.stringify(D)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  if (!template.includes('<!--PROMPTED_DATA-->')) throw new Error('template marker missing');
  return template.replace('<!--PROMPTED_DATA-->', () => `<script>window.PROMPTED_DATA=${payload};</script>`);
}
