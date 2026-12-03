import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

const [outputDirectory, nodeImage] = process.argv.slice(2)
if (!outputDirectory || !nodeImage?.includes('@sha256:')) {
  throw new Error('Usage: generate-native-notices.mjs OUTPUT_DIRECTORY DIGEST_PINNED_NODE_IMAGE')
}

const command = (file, args) => execFileSync(file, args, {
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
}).trimEnd()
const clean = (value) => String(value ?? '').replace(/[\t\r\n]/g, ' ')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const packageFormat = '${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\t${Architecture}\t${db:Status-Status}\n'
const packages = command('/usr/bin/dpkg-query', ['-W', `-f=${packageFormat}`])
  .split('\n')
  .map((line) => line.split('\t'))
  .filter((fields) => fields[5] === 'installed')
  .sort((a, b) => a[0].localeCompare(b[0], 'en'))
if (packages.length > 512) throw new Error('Unexpected runtime package count')

const licensePaths = new Set(['/usr/local/LICENSE'])
const javascriptPackages = []
const visited = new Set()
const walk = (directory, collectPackages = false, collectAllFiles = false) => {
  if (!existsSync(directory)) return
  const resolved = realpathSync(directory)
  if (visited.has(resolved)) return
  visited.add(resolved)
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      walk(path, collectPackages, collectAllFiles)
    } else if (entry.isSymbolicLink() && existsSync(path) && lstatSync(realpathSync(path)).isDirectory()) {
      walk(path, collectPackages, collectAllFiles)
    } else if (collectAllFiles || /^(?:unlicen[cs]e|licen[cs]e|copying|notice|copyright)(?:[.\-_].*)?$/i.test(entry.name)) {
      licensePaths.add(path)
    } else if (collectPackages && entry.name === 'package.json') {
      const metadata = JSON.parse(readFileSync(path, 'utf8'))
      if (typeof metadata.name === 'string' && typeof metadata.version === 'string') {
        javascriptPackages.push([
          metadata.name, metadata.version, metadata.license ?? '(see installed license files)', path,
        ].map(clean).join('\t'))
      }
    }
  }
}
walk('/usr/share/doc')
walk('/usr/share/common-licenses', false, true)
walk('/usr/local/lib/node_modules', true)
walk('/opt', true)
if (licensePaths.size > 2_048) throw new Error('Unexpected runtime license-file count')

const linkedInventory = []
for (const binary of ['/usr/local/bin/node', '/usr/bin/qpdf', '/usr/bin/prlimit', '/usr/bin/tini']) {
  const linked = command('/usr/bin/ldd', [binary])
  linkedInventory.push(`\n${binary}\n${linked}`)
  const paths = new Set([binary])
  for (const line of linked.split('\n')) {
    const path = line.match(/=>\s+(\/\S+)/)?.[1] ?? line.match(/^\s*(\/\S+)\s+\(/)?.[1]
    if (path) paths.add(path)
  }
  for (const path of paths) {
    if (path === '/usr/local/bin/node') {
      linkedInventory.push(`${path}\tOfficial Node binary; see /usr/local/LICENSE and process.versions`)
      continue
    }
    const resolved = realpathSync(path)
    const owner = command('/usr/bin/dpkg-query', ['-S', resolved])
    linkedInventory.push(`${path}\t${resolved}\t${owner}`)
  }
}

const nodeSource = `https://nodejs.org/download/release/${process.version}/node-${process.version}.tar.xz`
const references = [
  'Jellybox native runtime inventory',
  '',
  `Official Node image: ${nodeImage}`,
  `Node version: ${process.version}`,
  `Node source: ${nodeSource}`,
  `Node license: https://github.com/nodejs/node/blob/${process.version}/LICENSE`,
  'Official image recipe: https://github.com/nodejs/docker-node/tree/124c15078a1583bc7507428f416af056abb0ee2b/24/trixie-slim',
  `Platform: ${process.platform}/${process.arch}`,
  `qpdf: ${command('/usr/bin/qpdf', ['--version']).split('\n')[0]}`,
  `prlimit: ${command('/usr/bin/prlimit', ['--version'])}`,
  `tini: ${command('/usr/bin/tini', ['--version'])}`,
  '',
  'Node bundled component versions (including statically linked components):',
  JSON.stringify(process.versions, null, 2),
  '',
  'Installed Debian binary packages and matching source references:',
  'binary-package\tbinary-version\tsource-package\tsource-version\tarchitecture\tsource-reference',
  ...packages.map(([binary, version, source, sourceVersion, architecture]) => [
    binary, version, source, sourceVersion, architecture,
    `https://snapshot.debian.org/package/${encodeURIComponent(source)}/${encodeURIComponent(sourceVersion)}/`,
  ].join('\t')),
  '',
  'JavaScript packages inherited from the official Node image (not application server dependencies):',
  'name\tversion\tdeclared-license\tinstalled-package-json',
  ...javascriptPackages.sort(),
  '',
  'Dynamic linking and Debian file ownership:',
  ...linkedInventory,
  '',
  'Exact installed notice files included in native-notices.txt:',
  'sha256\tbytes\tinstalled-path',
]
const noticeParts = [Buffer.from([
  'Jellybox native runtime notices',
  '',
  `Base: ${nodeImage}`,
  `Node: ${process.version}; source: ${nodeSource}`,
  'See /native-runtime-inventory.txt for installed versions, source references, linked libraries, and notice hashes.',
  'This file concatenates installed notice/license bytes without rewriting their text.',
  'The image also retains the originals under /usr/share/doc, /usr/share/common-licenses, and /usr/local/LICENSE.',
  'Node\'s license includes its bundled components. Inherited Node tooling has separate notices below.',
  'This inventory is not legal approval or a complete corresponding-source distribution.',
  'Redistributors must assess each license and provide matching source, patches, build/relinking material, or offers where required.',
  '',
].join('\n'))]
for (const path of [...licensePaths].sort()) {
  const bytes = readFileSync(path)
  const digest = sha256(bytes)
  references.push(`${digest}\t${bytes.length}\t${path}`)
  noticeParts.push(
    Buffer.from(`\n===== BEGIN ${path} (${bytes.length} bytes; SHA256 ${digest}) =====\n`),
    bytes,
    Buffer.from(`\n===== END ${path} =====\n`),
  )
}
const notices = Buffer.concat(noticeParts)
const inventory = Buffer.from(`${references.join('\n')}\n`)
if (notices.length > 8 * 1024 * 1024 || inventory.length > 256 * 1024) {
  throw new Error('Native notices exceed the publication bounds')
}
mkdirSync(outputDirectory, { recursive: true })
writeFileSync(join(outputDirectory, 'native-notices.txt'), notices, { flag: 'wx', mode: 0o644 })
writeFileSync(join(outputDirectory, 'native-runtime-inventory.txt'), inventory, { flag: 'wx', mode: 0o644 })
console.log(`Native notices: ${notices.length} bytes; inventory: ${inventory.length} bytes; Debian packages: ${packages.length}; notice files: ${licensePaths.size}`)
