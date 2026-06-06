import { defineConfig } from 'tsup';

// Two builds, both emitted to /dist. The package ships zero runtime deps, so
// there is nothing to bundle in — this is purely a format converter.
//
// - Node entry: dual ESM + CJS (consumed via both `import` and `require`).
// - Browser entry: ESM only. Browser bundlers consume ESM, so a CJS browser
//   file would never be used — we don't emit one.
export default defineConfig([
    {
        entry: ['src/index.ts'],
        format: ['esm', 'cjs'],
        dts: true,
        outDir: 'dist',
        target: 'node16',
        clean: true,
        sourcemap: false,
        splitting: false,
        treeshake: true,
    },
    {
        entry: ['src/browser.ts'],
        format: ['esm'],
        dts: true,
        outDir: 'dist',
        target: 'es2022',
        clean: false, // keep the node build emitted above
        sourcemap: false,
        splitting: false,
        treeshake: true,
    },
]);
