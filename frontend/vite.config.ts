import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

const backendPort = process.env.BACKEND_PORT ?? '3000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { '/api': `http://localhost:${backendPort}`, '/ws': { target: `ws://localhost:${backendPort}`, ws: true } } },
})
