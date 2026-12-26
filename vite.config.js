import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained index.html, so it can be hosted anywhere.
export default defineConfig({ base: './', plugins: [react(), viteSingleFile()], build: { outDir: "docs" } });
