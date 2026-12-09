import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const sharedEnvDir = fileURLToPath(new URL('../../', import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, sharedEnvDir, '')

  return {
    envDir: sharedEnvDir,
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(env.SUPABASE_URL ?? ''),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(env.SUPABASE_ANON_KEY ?? ''),
      'import.meta.env.VITE_SERVER_URL': JSON.stringify(env.SERVER_PUBLIC_URL ?? ''),
    },
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
    },
  }
})
