import {expect, test} from 'vitest';
import * as installQtIFW from '../src/install-qtifw.js';
import * as findQtIFW from '../src/find-qtifw.js';
import {deleteFolderRecursive} from '../src/utils.js';

import * as process from 'process';
import * as cp from 'child_process';
import * as path from 'path';
import {fileURLToPath} from 'url';
import * as fs from 'fs';
import * as os from 'os';

const DIRNAME = path.dirname(fileURLToPath(import.meta.url));

// shows how the runner will run a javascript action with env / stdout protocol
test('integration test', async () => {
  //process.env['RUNNER_TEMP'] =
  //  process.env['RUNNER_TEMP'] || path.join(process.cwd(), '.tmp/');

  const workingDirectory = installQtIFW.getWorkingQtIFWWorkingDirectory();
  const installDirectory = path.join(workingDirectory, 'install');

  // Wipe the install if it exists...
  deleteFolderRecursive(workingDirectory);

  process.env['INPUT_QTIFW-VERSION'] = '4.x';
  const np = process.execPath;
  const ip = path.join(DIRNAME, '..', 'lib', 'main.js');
  const options: cp.ExecFileSyncOptions = {
    env: process.env
  };
  console.log(cp.execFileSync(np, [ip], options).toString());
});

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
    deleteFolderRecursive(workingDirectory);
  }
}, 300000);
