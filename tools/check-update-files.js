const {spawnSync} = require('node:child_process');

const limit = 100 * 1024 * 1024;
function git(args, input) {
  const result = spawnSync('git', args, {input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
  return result.stdout;
}

try {
  const paths = [':(icase)参考资料', ':(icase)参考资料/**'];
  const stagedReferences = git(['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z', '--', ...paths]);
  if (stagedReferences) throw new Error('Reference materials are staged. Unstage them before updating.');
  const outgoingReferences = git(['log', '--format=%H', '--diff-filter=ACMRT', 'origin/main..HEAD', '--', ...paths]);
  if (outgoingReferences.trim()) {
    throw new Error('Outgoing commits contain reference materials. Remove them from outgoing history before updating.');
  }
  const entries = git(['diff', '--cached', '--raw', '--no-abbrev', '--no-renames',
    '--diff-filter=ACMRT', '-z']).split('\0');
  const names = new Map();
  for (let i = 0; i + 1 < entries.length; i += 2) {
    const fields = entries[i].split(' ');
    if (fields.length < 5 || !/^[0-9a-f]{40,64}$/.test(fields[3])) {
      throw new Error('Could not inspect staged file metadata.');
    }
    names.set(fields[3], entries[i + 1]);
  }
  const outgoing = git(['rev-list', '--objects', '--no-object-names', 'HEAD', '^origin/main']);
  const ids = new Set([...names.keys(), ...outgoing.trim().split('\n').filter(Boolean)]);
  if (ids.size) {
    const objects = git(['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], `${[...ids].join('\n')}\n`);
    for (const line of objects.trim().split('\n')) {
      const [id, type, size] = line.split(' ');
      if (type === 'blob' && Number(size) > limit) {
        throw new Error(`File exceeds GitHub's 100 MiB limit: ${names.get(id) || `outgoing object ${id}`}. ` +
          'Remove it from the index or outgoing history before updating.');
      }
    }
  }
} catch (error) {
  console.error(`ERROR: Update file check failed: ${error.message}`);
  process.exitCode = 1;
}
