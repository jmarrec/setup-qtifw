import fs from 'fs';
import * as path from 'path';

export const IS_WINDOWS = process.platform === 'win32';
export const IS_DARWIN = process.platform === 'darwin';
export const IS_LINUX = process.platform === 'linux';
export const PLATFORM_WINDOWS = 'win32';
export const PLATFORM_DARWIN = 'darwin';
export const PLATFORM_LINUX = 'linux';
export const PLATFORM = process.platform;
export const ARCH = process.arch;

// We throw both Error objects and plain strings: get a message out of either
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function deleteFolderRecursive(directoryPath: string) {
  if (fs.existsSync(directoryPath)) {
    // core.info(`Wipping directory ${directoryPath}`);
    fs.readdirSync(directoryPath).forEach(file => {
      const curPath = path.join(directoryPath, file);
      if (fs.lstatSync(curPath).isDirectory()) {
        // recurse
        deleteFolderRecursive(curPath);
      } else {
        // delete file
        fs.unlinkSync(curPath);
      }
    });
    fs.rmdirSync(directoryPath);
  }
}
