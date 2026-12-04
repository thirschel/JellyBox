import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

const [rootfs, nodeImage] = process.argv.slice(2)
if (!rootfs || !nodeImage?.includes('@sha256:')) {
  throw new Error('Usage: stage-native-runtime.mjs NEW_ROOTFS DIGEST_PINNED_NODE_IMAGE')
}

const command = (file, args) => execFileSync(file, args, {
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
}).trimEnd()
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
mkdirSync(rootfs)
const copy = (path) => {
  const destination = join(rootfs, path)
  mkdirSync(dirname(destination), { recursive: true })
  copyFileSync(path, destination)
}

const linkedInventory = []
const shipped = new Set()
const owners = new Set(['base-files']) // /etc/os-release and /usr/share/common-licenses
for (const binary of ['/usr/local/bin/node', '/usr/bin/qpdf', '/usr/bin/prlimit', '/usr/bin/tini', '/bin/sh', '/bin/bash', '/usr/bin/cmp']) {
  const linked = command('/usr/bin/ldd', [binary])
  linkedInventory.push(`\n${binary}\n${linked}`)
  const paths = new Set([binary])
  for (const line of linked.split('\n')) {
    if (/^\s*linux-(?:vdso|gate)\S* \(/.test(line)) continue
    // On some architectures ldd prints the ELF interpreter as an absolute alias before "=>".
    const alias = line.match(/^\s*(\/\S+)\s+=>/)?.[1]
    if (alias) paths.add(alias)
    const path = line.match(/=>\s+(\/\S+)/)?.[1] ?? line.match(/^\s*(\/\S+)\s+\(/)?.[1]
    if (!path) throw new Error(`Unresolved ldd entry for ${binary}: ${line}`)
    paths.add(path)
  }
  for (const path of paths) {
    if (!shipped.has(path)) {
      copy(path)
      shipped.add(path)
    }
    if (path === '/usr/local/bin/node') {
      linkedInventory.push(`${path}\tOfficial Node binary; see /usr/local/LICENSE and process.versions`)
      continue
    }
    const resolved = realpathSync(path)
    const owner = command('/usr/bin/dpkg-query', ['-S', resolved])
    if (!owner.endsWith(`: ${resolved}`) || owner.includes('\n')) throw new Error(`Ambiguous package owner: ${owner}`)
    owners.add(owner.split(': ')[0])
    linkedInventory.push(`${path}\t${resolved}\t${owner}`)
  }
}

const packageFormat = '${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\t${Architecture}\n'
const packages = command('/usr/bin/dpkg-query', ['-W', `-f=${packageFormat}`, ...owners])
  .split('\n').map((line) => line.split('\t'))
// Keep distro and package versions discoverable by image scanners without shipping dpkg.
copy('/etc/os-release')
mkdirSync(join(rootfs, 'var/lib/dpkg'), { recursive: true })
writeFileSync(join(rootfs, 'var/lib/dpkg/status'), `${command('/usr/bin/dpkg-query', ['-s', ...owners])}\n`)
const licensePaths = new Set(['/usr/local/LICENSE'])
for (const [binary] of packages) {
  const directory = `/usr/share/doc/${binary.split(':')[0]}`
  licensePaths.add(join(directory, 'copyright'))
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isDirectory() && /^(?:unlicen[cs]e|licen[cs]e|copying|notice|copyright)(?:[.\-_].*)?$/i.test(entry.name)) {
      licensePaths.add(join(entry.parentPath, entry.name))
    }
  }
}
for (const name of readdirSync('/usr/share/common-licenses')) licensePaths.add(join('/usr/share/common-licenses', name))

const nodeSource = `https://nodejs.org/download/release/${process.version}/node-${process.version}.tar.xz`
const references = [
  'Jellybox native runtime inventory',
  '',
  `Official Node image: ${nodeImage}`,
  `Node version: ${process.version}`,
  `Node executable: strip --strip-unneeded (${command('/usr/bin/strip', ['--version']).split('\n')[0]})`,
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
  'Debian packages supplying runtime files and matching source references:',
  'binary-package\tbinary-version\tsource-package\tsource-version\tarchitecture\tsource-reference',
  ...packages.map(([binary, version, source, sourceVersion, architecture]) => [
    binary, version, source, sourceVersion, architecture,
    `https://snapshot.debian.org/package/${encodeURIComponent(source)}/${encodeURIComponent(sourceVersion)}/`,
  ].join('\t')),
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
  'Node\'s license includes its bundled components.',
  'This inventory is not legal approval or a complete corresponding-source distribution.',
  'Redistributors must assess each license and provide matching source, patches, build/relinking material, or offers where required.',
  '',
].join('\n'))]
for (const path of [...licensePaths].sort()) {
  copy(path)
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
const outputDirectory = join(rootfs, 'app/dist')
mkdirSync(outputDirectory, { recursive: true })
writeFileSync(join(outputDirectory, 'native-notices.txt'), notices, { flag: 'wx', mode: 0o644 })
writeFileSync(join(outputDirectory, 'native-runtime-inventory.txt'), inventory, { flag: 'wx', mode: 0o644 })
console.log(`Native notices: ${notices.length} bytes; inventory: ${inventory.length} bytes; Debian packages: ${packages.length}; notice files: ${licensePaths.size}`)
