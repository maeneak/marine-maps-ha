import { defineConfig } from 'vite';

// Builds one self-contained ES module that Home Assistant loads as a dashboard resource.
export default defineConfig({
  build: {
    // MapLibre ships modern syntax; down-levelling it would only add bulk.
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    lib: {
      entry: 'src/marine-map-card.ts',
      formats: ['es'],
      fileName: () => 'marine-map-card.js',
    },
  },
});
