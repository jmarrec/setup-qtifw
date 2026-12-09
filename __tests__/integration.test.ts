import {expect, test} from 'vitest';
import * as installQtIFW from '../src/install-qtifw.js';
import * as findQtIFW from '../src/find-qtifw.js';

import * as process from 'process';
import * as cp from 'child_process';
import * as path from 'path';
import {fileURLToPath} from 'url';
import * as fs from 'fs';
import * as os from 'os';

const DIRNAME = path.dirname(fileURLToPath(import.meta.url));

// Run the bundled action (dist/index.js, so run 'npm run package' first) the way the runner does:
// inputs as INPUT_* env vars, outputs as '::set-output' lines on stdout since GITHUB_OUTPUT is not set.
// GITHUB_ACTIONS is unset so the Linux apt-get step is skipped.
function runAction(qtifwVersion: string, workingDirectory: string) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    QT_IFW_WORKING_DIR: workingDirectory,
    'INPUT_QTIFW-VERSION': qtifwVersion
  };
  for (const key of ['GITHUB_ACTIONS', 'GITHUB_OUTPUT', 'GITHUB_PATH']) {
    delete env[key];
  }
  return cp.spawnSync(
    process.execPath,
    [path.join(DIRNAME, '..', 'dist', 'index.js')],
    {env, encoding: 'utf8'}
  );
}

test('dist/index.js installs QtIFW end to end', () => {
  const workingDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'qtifw-'));
  try {
    const result = runAction('4.11', workingDirectory);
    expect(result.status, result.stdout + result.stderr).toEqual(0);
    expect(result.stdout).toMatch(
      /::set-output name=qtifw-version::4\.11\.\d+/
    );
    expect(result.stdout).toMatch(
      /::set-output name=qtifw-archive-url::https:\/\/download\.qt\.io\/online\/qtsdkrepository\/.*\.7z/
    );
    const binDir = path.join(workingDirectory, 'install', 'bin');
    expect(result.stdout).toContain(
      `::set-output name=qtifw-bin-dir::${binDir}`
    );
    const exe = process.platform === 'win32' ? '.exe' : '';
    expect(fs.existsSync(path.join(binDir, `binarycreator${exe}`))).toBe(true);
  } finally {
    fs.rmSync(workingDirectory, {recursive: true, force: true});
  }
}, 300000);

test('dist/index.js fails with a message for an unavailable version', () => {
  const workingDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'qtifw-'));
  try {
    const result = runAction('4.6', workingDirectory);
    expect(result.status).toEqual(1);
    expect(result.stdout).toMatch(
      /::error::Invalid version given: available versions for '\w+' are: 4\./
    );
  } finally {
    fs.rmSync(workingDirectory, {recursive: true, force: true});
  }
}, 60000);

test('installQtIFW downloads, verifies and extracts the archive', async () => {
  const workingDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'qtifw-'));
  process.env['QT_IFW_WORKING_DIR'] = workingDirectory;
  try {
    // Latest tools_ifw_411 folder: resolve '4.11' so a future 4.11.x patch still works
    const version = await findQtIFW.requestQtIndex('4.11');
    const archive = await findQtIFW.getArchiveLinkForSpecificVersion(version);
    await installQtIFW.installQtIFW(archive);

    // 4.11 layout has bin/ at the root of the archive
    const binDir = installQtIFW.findBinDir(
      path.join(workingDirectory, 'install')
    ) as string;
    expect(binDir).toEqual(path.join(workingDirectory, 'install', 'bin'));
    const exe = process.platform === 'win32' ? '.exe' : '';
    for (const tool of ['binarycreator', 'installerbase', 'repogen']) {
      expect(fs.existsSync(path.join(binDir, `${tool}${exe}`))).toBe(true);
    }
    expect(process.env['PATH']?.split(path.delimiter)).toContain(binDir);
  } finally {
    delete process.env['QT_IFW_WORKING_DIR'];
    fs.rmSync(workingDirectory, {recursive: true, force: true});
  }
}, 300000);
