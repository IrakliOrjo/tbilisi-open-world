import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: { port: 5173, open: false },
  build: {
    target: 'es2023',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        greybox: resolve(import.meta.dirname, 'tools/greybox.html'),
        map: resolve(import.meta.dirname, 'tools/map.html'),
        bench: resolve(import.meta.dirname, 'tools/bench.html'),
        character: resolve(import.meta.dirname, 'tools/character.html'),
        gestures: resolve(import.meta.dirname, 'tools/gestures.html'),
        cast: resolve(import.meta.dirname, 'tools/cast.html'),
        animal: resolve(import.meta.dirname, 'tools/animal.html'),
        vehicle: resolve(import.meta.dirname, 'tools/vehicle.html'),
        sounds: resolve(import.meta.dirname, 'tools/sounds.html'),
      },
    },
  },
});
