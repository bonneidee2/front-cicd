import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves this repo at https://bonneidee2.github.io/front-cicd/
  base: '/front-cicd/',
  plugins: [react()],
  build: {
    rolldownOptions: {
      input: { main: page('./index.html'), planner: page('./planner/index.html'), game: page('./game/index.html') },
    },
  },
})
