import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Fixed port: if 5173 is busy Vite must fail instead of silently moving to 5174.
  // A different port is a different origin, which means a different (empty) localStorage.
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
})
