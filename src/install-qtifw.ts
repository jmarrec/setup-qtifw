import fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as core from '@actions/core';
import * as tc from '@actions/tool-cache';
import * as exec from '@actions/exec';
import * as io from '@actions/io';
import {IIfwArchive} from './find-qtifw.js';

import {IS_WINDOWS, IS_LINUX, ARCH, errorMessage} from './utils.js';

export function getWorkingQtIFWWorkingDirectory() {
  let qtIFWPathDestDir: string;
  if (process.env['QT_IFW_WORKING_DIR']) {
    qtIFWPathDestDir = process.env['QT_IFW_WORKING_DIR'];
  } else {
    qtIFWPathDestDir = path.join(process.cwd(), '.tmp/');
    if (process.env['RUNNER_TEMP']) {
      qtIFWPathDestDir = path.join(
        process.env['RUNNER_TEMP'],
        crypto.randomUUID()
      );
    }
  }

  process.env['QT_IFW_WORKING_DIR'] = qtIFWPathDestDir;
  core.debug(`Working Directory: ${qtIFWPathDestDir}`);
  return qtIFWPathDestDir;
}

export async function sha1sum(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    fs.createReadStream(filePath)
      .on('error', reject)
      .on('data', chunk => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

async function downloadArchive(
  archive: IIfwArchive,
  destPath: string
): Promise<string> {
  if (fs.existsSync(destPath) && (await sha1sum(destPath)) === archive.sha1) {
    core.info(`Archive already exists at ${destPath}`);
    return destPath;
  }

  let archivePath: string;
  try {
    archivePath = await tc.downloadTool(archive.url, destPath);
  } catch (error) {
    // download.qt.io redirects to a mirror, try once more in case we got a bad one
    core.warning(
      `Initial download failed '${archive.url}' with error: ${errorMessage(error)}. Retrying once.`
    );
    if (fs.existsSync(destPath)) {
      fs.unlinkSync(destPath);
    }
    archivePath = await tc.downloadTool(archive.url, destPath);
  }
  core.info(`Downloaded archive at "${archivePath}"`);

  const actualSha1 = await sha1sum(archivePath);
  if (actualSha1 !== archive.sha1) {
    throw new Error(
      `SHA1 mismatch for '${archivePath}': expected ${archive.sha1}, got ${actualSha1}`
    );
  }
  core.info(`SHA1 verified: ${actualSha1}`);
  return archivePath;
}

// 7-Zip is preinstalled and on the PATH on GitHub-hosted runners (eg via the 7zip.install choco package on Windows)
export async function find7z(): Promise<string> {
  for (const candidate of ['7z', '7zz', '7za']) {
    const found = await io.which(candidate, false);
    if (found) {
      return found;
    }
  }
  return '';
}

async function extractArchive(
  archivePath: string,
  destDir: string
): Promise<string> {
  // Note: tc.extract7z can't be used: it's Windows-only, and without an explicit 7z path
  // it relies on a script and 7zdec.exe shipped inside @actions/tool-cache, which ncc does not bundle into dist/
  const sevenZip = await find7z();
  if (!sevenZip) {
    throw new Error(
      'Could not find a 7z executable (7z, 7zz or 7za) on the PATH, it is required to extract QtIFW'
    );
  }
  core.info(`Using 7z at '${sevenZip}'`);
  fs.mkdirSync(destDir, {recursive: true});
  await exec.exec(sevenZip, ['x', '-y', `-o${destDir}`, archivePath], {
    silent: !core.isDebug()
  });
  return destDir;
}

// The archive layout varies between versions: 4.11 has 'bin/' at the root,
// older ones (eg 4.8) have 'Tools/QtInstallerFramework/4.8/bin/'.
// Look for the 'bin' directory that contains binarycreator.
export function findBinDir(rootDir: string, maxDepth = 4): string | null {
  const exe = IS_WINDOWS ? 'binarycreator.exe' : 'binarycreator';
  let dirs = [rootDir];
  for (let depth = 0; depth <= maxDepth && dirs.length > 0; ++depth) {
    const next: string[] = [];
    for (const dir of dirs) {
      if (path.basename(dir) === 'bin' && fs.existsSync(path.join(dir, exe))) {
        return dir;
      }
      for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        if (entry.isDirectory()) {
          next.push(path.join(dir, entry.name));
        }
      }
    }
    dirs = next;
  }
  return null;
}

export async function installQtIFW(archive: IIfwArchive) {
  core.info(`Download from "${archive.url}"`);

  const workingDir = getWorkingQtIFWWorkingDirectory();
  fs.mkdirSync(workingDir, {recursive: true});
  const archivePath = await downloadArchive(
    archive,
    path.join(workingDir, path.basename(archive.url))
  );

  const installDir = path.join(workingDir, 'install');
  core.info(`Extracting to ${installDir}`);
  await extractArchive(archivePath, installDir);

  const binDir = findBinDir(installDir);
  if (binDir == null) {
    throw new Error(
      `Extraction failed: could not find 'bin/binarycreator' under '${installDir}'`
    );
  }

  core.info(`Adding '${binDir}' to PATH`);
  core.setOutput('qtifw-bin-dir', binDir);
  core.addPath(binDir);
}

export async function installRequiredSystemDeps() {
  if (process.env['GITHUB_ACTIONS']) {
    if (IS_LINUX) {
      core.info('Running apt-get update');
      await exec.exec('sudo', ['apt-get', 'update'], {silent: true});

      core.info(
        'Installing required system libraries: libxkbcommon-x11-0 xorg-dev libgl1-mesa-dev libxcb-icccm4-dev libxcb-image0-dev libxcb-keysyms1-dev libxcb-render-util0-dev libxcb-xinerama0-dev libxcb-randr0-dev libxcb-shape0 libxcb-cursor0 libdbus-1-3 libwebp-dev'
      );

      await exec.exec(
        'sudo',
        [
          'apt-get',
          '-y',
          'install',
          'libxkbcommon-x11-0',
          'xorg-dev',
          'libgl1-mesa-dev',
          'libxcb-icccm4-dev',
          'libxcb-image0-dev',
          'libxcb-keysyms1-dev',
          'libxcb-render-util0-dev',
          'libxcb-xinerama0-dev',
          'libxcb-randr0-dev',
          'libxcb-shape0',
          'libxcb-cursor0',
          'libdbus-1-3',
          'libwebp-dev'
        ],
        {silent: true}
      );
      if (ARCH == 'arm64') {
        if (!fs.existsSync('/lib/aarch64-linux-gnu/libwebp.so.6')) {
          core.info(
            'Linux arm64: libwebp.so from installer is outdated, symlink: ln -sf libwebp.so.7 /lib/aarch64-linux-gnu/libwebp.so.6'
          );
          // fs.symlinkSync('libwebp.so.7', '/lib/aarch64-linux-gnu/libwebp.so.6')
          await exec.exec(
            'sudo',
            [
              'ln',
              '-sf',
              'libwebp.so.7',
              '/lib/aarch64-linux-gnu/libwebp.so.6'
            ],
            {silent: true}
          );
        }
        if (!fs.existsSync('/lib/aarch64-linux-gnu/libtiff.so.5')) {
          core.info(
            'Linux arm64: libtiff.so from installer is outdated, symlink: ln -sf libtiff.so.6 /lib/aarch64-linux-gnu/libtiff.so.5'
          );
          await exec.exec(
            'sudo',
            [
              'ln',
              '-sf',
              'libtiff.so.6',
              '/lib/aarch64-linux-gnu/libtiff.so.5'
            ],
            {silent: true}
          );
        }
      }
    }
  }
}
