import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const docs = path.join(root, 'docs');
const wiki = process.argv[2];
if (!wiki) throw new Error('Usage: npm run docs:wiki -- <wiki-checkout>');
const destination = path.resolve(wiki);
const relativeDestination = path.relative(root, destination);
if (!relativeDestination || (!relativeDestination.startsWith(`..${path.sep}`) &&
    relativeDestination !== '..' && !path.isAbsolute(relativeDestination))) {
  throw new Error('Use a wiki checkout outside the source repository.');
}
if (!(await stat(path.join(destination, '.git'))).isDirectory()) {
  throw new Error('The destination must be a cloned wiki repository.');
}

async function markdownFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await markdownFiles(fullPath));
    else if (entry.name.endsWith('.md')) files.push(fullPath);
  }
  return files;
}

const pages = new Map((await markdownFiles(docs)).map(file => {
  const relative = path.relative(docs, file).split(path.sep).join('/');
  const name = relative === 'README.md' ? 'Home'
    : relative === 'tools/README.md' ? 'Tool-reference'
      : relative.replace(/\.md$/, '').replaceAll('/', '-');
  return [file, name];
}));
const repository = 'https://github.com/thirschel/JellyBox';
for (const [file, name] of pages) {
  const source = await readFile(file, 'utf8');
  const links = [...source.matchAll(/!?\[[^\]\n]*\]\(([^)\s]+)\)/g)];
  let content = source;
  for (const match of links.reverse()) {
    const target = match[1];
    if (/^(?:[a-z][a-z\d+.-]*:|#|\/)/i.test(target)) continue;
    const [relative, fragment] = target.split('#', 2);
    const linkedFile = path.resolve(path.dirname(file), decodeURIComponent(relative));
    const page = pages.get(linkedFile);
    const sourcePath = path.relative(root, linkedFile);
    if (sourcePath.startsWith('..') || path.isAbsolute(sourcePath)) {
      throw new Error(`Link outside the repository in ${file}: ${target}`);
    }
    await stat(linkedFile);
    const url = page ? `${repository}/wiki/${page}`
      : `${repository}/blob/master/${sourcePath.split(path.sep).map(encodeURIComponent).join('/')}`;
    const replacement = match[0].replace(`(${target})`, `(${url}${fragment ? `#${fragment}` : ''})`);
    content = content.slice(0, match.index) + replacement + content.slice(match.index + match[0].length);
  }
  await writeFile(path.join(destination, `${name}.md`), content);
}
await writeFile(path.join(destination, '_Sidebar.md'),
  `[Documentation](${repository}/wiki)\n\n` +
  `[Tool reference](${repository}/wiki/Tool-reference)\n\n` +
  `[Docker deployment](${repository}/wiki/docker)\n\n` +
  `[Source development](${repository}/wiki/development)\n\n` +
  `[MCP for agents](${repository}/wiki/mcp)\n\n` +
  `[Privacy](${repository}/wiki/privacy)\n`);
console.log(`Prepared ${pages.size} documentation pages in ${destination}. Review, commit, and push the wiki checkout to publish.`);
