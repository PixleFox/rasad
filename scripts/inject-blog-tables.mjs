import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { blogPosts } from '../src/data/blogPosts.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function tableHtml(table) {
  return `<div style="overflow-x:auto"><table><caption>${escapeHtml(table.caption)}</caption><thead><tr>${table.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}

for (const post of blogPosts) {
  const tables = post.sections.filter((section) => section.table)
  if (!tables.length) continue
  const outputPath = path.join(root, 'dist', 'blog', post.slug, 'index.html')
  let html = fs.readFileSync(outputPath, 'utf8')
  for (const section of tables) {
    if (html.includes(`data-blog-table="${escapeHtml(section.table.caption)}"`)) continue
    const heading = `<h2>${escapeHtml(section.heading)}</h2>`
    if (!html.includes(heading)) throw new Error(`Missing heading for table injection: ${post.slug}`)
    html = html.replace(heading, `${heading}${tableHtml(section.table)}`)
  }
  fs.writeFileSync(outputPath, html)
}

console.log('Injected crawlable blog tables.')
