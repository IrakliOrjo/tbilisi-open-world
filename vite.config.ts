import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * The built game carries the world's model files packed (gzip): far.glb is 21 MB as the pipeline writes it and
 * 6 MB packed, a street tile a quarter of its size. The hosting packs text files on the way to the browser but
 * not these, so the build does it and the game unpacks them itself (see readModel in src/game/world.ts). The
 * development server serves them as they are.
 */
function packWorld(): Plugin {
  let out = '';
  return {
    name: 'pack-world',
    apply: 'build',
    configResolved(config) { out = resolve(config.root, config.build.outDir); },
    closeBundle() {
      let before = 0, after = 0, files = 0;
      const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name);
          if (statSync(path).isDirectory()) walk(path);
          else if (name.endsWith('.glb')) {
            const plain = readFileSync(path), packed = gzipSync(plain, { level: 9 });
            writeFileSync(`${path}.gz`, packed);
            rmSync(path);
            before += plain.length; after += packed.length; files++;
          }
        }
      };
      try { walk(join(out, 'world')); } catch (e) { if ((e as { code?: string }).code !== 'ENOENT') throw e; }
      if (files) console.log(`\nworld: ${files} model files packed, ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);
    },
  };
}

export default defineConfig({
  server: { port: 5173, open: false },
  plugins: [packWorld()],
  build: {
    target: 'es2023',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        greybox: resolve(import.meta.dirname, 'tools/greybox.html'),
        map: resolve(import.meta.dirname, 'tools/map.html'),
        bench: resolve(import.meta.dirname, 'tools/bench.html'),
        character: resolve(import.meta.dirname, 'tools/character.html'),
        animal: resolve(import.meta.dirname, 'tools/animal.html'),
        vehicle: resolve(import.meta.dirname, 'tools/vehicle.html'),
        sounds: resolve(import.meta.dirname, 'tools/sounds.html'),
      },
    },
  },
});
