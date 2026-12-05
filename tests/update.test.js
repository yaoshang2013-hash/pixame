const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

test('update script backs up saves and refuses to publish staged or outgoing saves', {skip: process.platform !== 'win32'}, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-update-test-'));
  const repo = path.join(root, 'repo');
  const remote = path.join(root, 'remote.git');
  const defaultGit = path.join(process.env.ProgramFiles || '', 'Git', 'cmd', 'git.exe');
  const git = fs.existsSync(defaultGit) ? defaultGit : 'git';
  const env = {...process.env, USERPROFILE: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig')};
  function run(command, args, cwd, input) {
    const result = spawnSync(command, args, {cwd, env, input, encoding: 'utf8', timeout: 30000});
    assert.ifError(result.error);
    return result;
  }
  function gitRun(...args) {
    const result = run(git, args, repo);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  try {
    fs.mkdirSync(repo);
    let result = run(git, ['init', '--bare', remote], root);
    assert.equal(result.status, 0, result.stderr);
    result = run(git, ['init', '-b', 'main'], repo);
    assert.equal(result.status, 0, result.stderr);
    gitRun('config', 'user.name', 'Test User');
    gitRun('config', 'user.email', 'test@example.invalid');
    gitRun('remote', 'add', 'origin', remote);
    fs.mkdirSync(path.join(repo, 'save-data'));
    const accountPath = path.join(repo, 'save-data', 'accounts.json');
    fs.writeFileSync(accountPath, 'old test save');
    fs.writeFileSync(path.join(repo, 'app.txt'), 'old code');
    gitRun('add', '.');
    gitRun('commit', '-m', 'fixture');
    gitRun('push', '-u', 'origin', 'main');
    fs.copyFileSync(path.join(__dirname, '..', 'update.bat'), path.join(repo, 'update.bat'));
    fs.copyFileSync(path.join(__dirname, '..', '.gitignore'), path.join(repo, '.gitignore'));
    fs.mkdirSync(path.join(repo, 'tools'));
    fs.copyFileSync(path.join(__dirname, '..', 'tools', 'check-update-files.js'),
      path.join(repo, 'tools', 'check-update-files.js'));
    fs.writeFileSync(accountPath, 'new test save');
    fs.writeFileSync(path.join(repo, 'app.txt'), 'new code');
    fs.mkdirSync(path.join(repo, 'node_modules'));
    fs.writeFileSync(path.join(repo, 'node_modules', 'local.txt'), 'dependency');
    fs.writeFileSync(path.join(repo, '.env.local'), 'local configuration');
    assert.deepEqual(gitRun('check-ignore', 'node_modules/local.txt', '.env.local').split(/\r?\n/),
      ['node_modules/local.txt', '.env.local']);

    result = run(process.env.ComSpec, ['/d', '/c', 'update.bat'], repo, 'test update\r\n\r\n');
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(gitRun('show', 'HEAD:save-data/accounts.json'), 'old test save');
    assert.equal(fs.readFileSync(accountPath, 'utf8'), 'new test save');
    assert.equal(gitRun('ls-files', '--', 'node_modules', '.env.local'), '');
    const backups = fs.readdirSync(path.join(root, 'PixameBackups'));
    assert.equal(backups.length, 1);
    assert.equal(fs.readFileSync(path.join(root, 'PixameBackups', backups[0], 'accounts.json'), 'utf8'), 'new test save');
    assert.equal(gitRun('rev-parse', 'HEAD'), gitRun('rev-parse', 'origin/main'));

    const referenceDir = path.join(repo, '参考资料');
    fs.mkdirSync(referenceDir);
    fs.writeFileSync(path.join(referenceDir, 'reference.jar'), 'local only');
    result = run(process.env.ComSpec, ['/d', '/c', 'update.bat'], repo, '\r\n');
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(gitRun('ls-files', '--', '参考资料'), '');
    gitRun('add', '-f', '参考资料/reference.jar');
    const cleanHead = gitRun('rev-parse', 'HEAD');
    result = run(process.env.ComSpec, ['/d', '/c', 'update.bat'], repo, '\r\n');
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /Reference materials are staged/);
    assert.equal(gitRun('rev-parse', 'HEAD'), cleanHead);
    gitRun('rm', '--cached', '--', '参考资料/reference.jar');
    assert.equal(fs.readFileSync(path.join(referenceDir, 'reference.jar'), 'utf8'), 'local only');

    const largeFile = path.join(repo, 'large.bin');
    fs.writeFileSync(largeFile, '');
    fs.truncateSync(largeFile, 100 * 1024 * 1024 + 1);
    gitRun('add', 'large.bin');
    result = run(process.env.ComSpec, ['/d', '/c', 'update.bat'], repo, '\r\n');
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /exceeds GitHub.s 100 MiB limit/);
    assert.equal(gitRun('rev-parse', 'HEAD'), cleanHead);
    gitRun('rm', '--cached', 'large.bin');

    gitRun('add', '-f', 'save-data/accounts.json');
    const head = gitRun('rev-parse', 'HEAD');
    result = run(process.env.ComSpec, ['/d', '/c', 'update.bat'], repo, '\r\n');
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /Save data is already staged/);
    assert.equal(gitRun('rev-parse', 'HEAD'), head);
    assert.equal(gitRun('diff', '--cached', '--name-only'), 'save-data/accounts.json');

    gitRun('commit', '-m', 'fixture private save');
    const privateHead = gitRun('rev-parse', 'HEAD');
    result = run(process.env.ComSpec, ['/d', '/c', 'update.bat'], repo, '\r\n');
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /Outgoing commits contain save data/);
    assert.equal(gitRun('rev-parse', 'HEAD'), privateHead);
    assert.equal(gitRun('rev-parse', 'origin/main'), head);

    gitRun('add', 'large.bin');
    gitRun('commit', '-m', 'fixture large file');
    gitRun('rm', 'large.bin');
    gitRun('commit', '-m', 'fixture remove large file');
    result = run(process.execPath, [path.join(repo, 'tools', 'check-update-files.js')], repo);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /exceeds GitHub.s 100 MiB limit/);

    gitRun('add', '-f', '参考资料/reference.jar');
    gitRun('commit', '-m', 'fixture reference material');
    gitRun('rm', '参考资料/reference.jar');
    gitRun('commit', '-m', 'fixture remove reference');
    result = run(process.execPath, [path.join(repo, 'tools', 'check-update-files.js')], repo);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Outgoing commits contain reference materials/);
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});
