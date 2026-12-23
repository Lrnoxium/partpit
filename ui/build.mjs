// Arayüzü derler: src/ -> dist/ (tek js, tek css, yazı tipi). Çıktı Go programına gömülür.
import * as esbuild from 'esbuild'
import { cp, mkdir, readFile, rm } from 'node:fs/promises'

const watch = process.argv.includes('--watch')
const out = 'dist'
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })

// "icon:resistor" -> Tabler simgesinin yalnızca iç çizgileri
const icons = {
  name: 'icons',
  setup(b) {
    b.onResolve({ filter: /^icon:/ }, a => ({ path: a.path.slice(5), namespace: 'icon' }))
    b.onLoad({ filter: /.*/, namespace: 'icon' }, async a => {
      const svg = await readFile(`node_modules/@tabler/icons/icons/outline/${a.path}.svg`, 'utf8')
      const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s+/g, ' ').trim()
      return { contents: inner, loader: 'text' }
    })
  },
}

const ctx = await esbuild.context({
  entryPoints: { app: 'src/main.tsx', style: 'src/styles.css' },
  bundle: true, outdir: out, minify: !watch, sourcemap: watch ? 'inline' : false,
  target: ['chrome111'], jsx: 'automatic', jsxImportSource: 'preact', charset: 'utf8',
  loader: { '.woff2': 'file' }, assetNames: '[name]', legalComments: 'none', plugins: [icons], logLevel: 'info',
})
await cp('src/index.html', `${out}/index.html`)
await cp('src/icon.svg', `${out}/icon.svg`)
await cp('foto', `${out}/foto`, { recursive: true, filter: f => !f.endsWith('.md') })
if (watch) await ctx.watch()
else { await ctx.rebuild(); await ctx.dispose() }
