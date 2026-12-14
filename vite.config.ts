import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The path the site is served under. Locally and on a custom domain that's the root; on GitHub
  // Pages it's the repo's subfolder (e.g. /finvis/), which the deploy workflow passes in.
  base: process.env.BASE_PATH || '/',
})
