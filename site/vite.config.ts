import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Base assumes a GitHub Pages project site (username.github.io/deskwarden/).
// Change to '/' when a custom domain is attached.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/deskwarden/',
});
