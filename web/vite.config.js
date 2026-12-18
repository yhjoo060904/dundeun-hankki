import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// npm run build:html → HTML 파일 하나 (화면·데이터·글꼴을 모두 안에 넣음)
export default defineConfig(({ mode }) => {
  const single = mode === 'single'
  return {
    plugins: [react(), ...(single ? [viteSingleFile()] : [])],
    base: single ? './' : '/',
    resolve: single
      ? {
          alias: {
            'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css': 'pretendard/dist/web/variable/pretendardvariable.css',
          },
        }
      : {},
    build: single ? { outDir: 'dist-html', assetsInlineLimit: 100000000, cssCodeSplit: false } : {},
    server: {
      host: true,
      port: 5173,
      proxy: { '/api': 'http://127.0.0.1:8000' },
    },
  }
})
