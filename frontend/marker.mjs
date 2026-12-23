import { writeFile, copyFile } from 'node:fs/promises'
const revision = process.env.VITE_REVISION
if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('Provide VITE_REVISION as a full commit SHA')
await writeFile(
  'pages/health.json',
  JSON.stringify({ service: 'pulseops', edition: 'browser', revision }) + '\n',
)
await copyFile('notices.txt', 'pages/notices.txt')
await writeFile('pages/.nojekyll', '')
