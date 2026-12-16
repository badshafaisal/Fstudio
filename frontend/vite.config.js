import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const nm = (...parts) => path.resolve(__dirname, 'node_modules', ...parts)

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@studioos/sdk': path.resolve(__dirname, 'src/sdk/index.js'),
      '@modules': path.resolve(__dirname, '../modules'),
      react: nm('react'),
      'react-dom': nm('react-dom'),
      'lucide-react': nm('lucide-react'),
    },
    dedupe: ['react', 'react-dom', 'lucide-react'],
  },
  server: {
    fs: {
      allow: [path.resolve(__dirname, '..')],
    },
  },
})
