// Starts the program of the container on the built pages. It needs "npm run build" and Go, no stack.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect } from '@playwright/test';

const here = fileURLToPath(new URL('.', import.meta.url));

export async function serve(): Promise<{ origin: string; stop: () => void }> {
  const folder = mkdtempSync(join(tmpdir(), 'origin-'));
  const program = join(folder, 'serve');
  const built = spawnSync('go', ['build', '-o', program, '.'], {
    cwd: join(here, '../../../yggdrasil/serve'),
    env: { ...process.env, GOWORK: 'off' },
    encoding: 'utf8',
  });
  expect(built.status, built.stderr).toBe(0);
  const flags = [`-files=${join(here, '../dist')}`, '-base=/', '-frame-preview=/_preview/'];
  const server = spawn(program, [...flags, '-listen=127.0.0.1:0', '-internal=127.0.0.1:0']);
  const origin = await new Promise<string>((resolve, reject) => {
    server.once('exit', (code) => reject(new Error(`serve ended with ${code}`)));
    server.stdout.on('data', (line) => {
      const address = /"public":"([^"]+)"/.exec(String(line))?.[1];
      if (address) resolve(`http://${address}`);
    });
  });
  return {
    origin,
    stop: () => {
      server.kill('SIGTERM');
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
