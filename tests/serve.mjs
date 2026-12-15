// Static test origin with production response headers, including AudioWorklet fetches.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
const { headers } = JSON.parse(readFileSync('vercel.json'))
const types = {
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}
createServer((req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url
  const type = types[extname(path)]
  if (!type || !/^\/[\w.\/-]+$/.test(path) || path.includes('..')) return res.writeHead(404).end()
  for (const { key, value } of headers[0].headers) res.setHeader(key, value)
  try {
    const data = readFileSync('dist' + path)
    res.writeHead(200, { 'Content-Type': type })
    res.end(data)
  } catch {
    res.writeHead(404).end()
  }
}).listen(48137, '127.0.0.1')
