// Fails when the built portal can still make a style element, which the content security policy
// refuses.
import { fileURLToPath } from 'node:url';
import { findStyleElements } from '@iraven/odin-ui/vite/check';
import { build } from 'vite';

const root = fileURLToPath(new URL('../app/', import.meta.url));
const found = await findStyleElements({ build, root, configFile: `${root}vite.config.ts` });
if (found.length > 0) {
  console.error(`These modules of the bundle can make a style element:\n${found.join('\n')}`);
  process.exit(1);
}
console.log('No style element in the bundle.');
