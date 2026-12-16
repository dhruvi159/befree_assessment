import { mergeConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import config from '../vite.config'

const { categories } = parse(readFileSync('../backend/config/categories.yaml', 'utf8'))
export default mergeConfig(config, {
  base: '/befree_assessment/',
  plugins: [{
    name: 'pages-system-fonts',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('/src/index.css')) {
        return readFileSync(id, 'utf8').split('\n').filter(line => !line.includes('fonts.googleapis.com')).join('\n')
      }
    },
  }],
  build: { target: 'es2022' },
  define: { __CATEGORIES__: JSON.stringify(categories) },
  resolve: {
    alias: [
      { find: /^\.\.?\/api\/client$/, replacement: resolve('pages/client.ts') },
      { find: './pages/Settings', replacement: resolve('pages/Settings.tsx') },
    ],
  },
})
