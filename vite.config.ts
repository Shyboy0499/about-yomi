import { defineConfig } from 'vite';

// `base: './'` keeps every asset path relative, so the build works on
// GitHub Pages under /about-yomi/ or on any other host and folder.
export default defineConfig({
    base: './',
    build: {
        target: 'es2022',
        chunkSizeWarningLimit: 1400,
    },
    worker: { format: 'es' },
});
