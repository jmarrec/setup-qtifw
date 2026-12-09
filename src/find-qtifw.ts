import * as core from '@actions/core';
import * as semver from 'semver';
import * as cheerio from 'cheerio/slim';

import {
  PLATFORM,
  ARCH,
  PLATFORM_WINDOWS,
  PLATFORM_DARWIN,
  PLATFORM_LINUX,
  errorMessage
} from './utils.js';

// The prebuilt QtIFW binaries live in the online repository used by the Qt
// Online Installer: <ROOT>/<os>/ifw/tools_ifw_<MAJMIN>/Updates.xml
export const ONLINE_REPO_URL = 'https://download.qt.io/online/qtsdkrepository/';

// Map node's process.platform/process.arch to the online repository OS folder
export function getOnlineRepoOsFolder(platform: string, arch: string): string {
  if (platform === PLATFORM_LINUX) {
    return arch === 'arm64' ? 'linux_arm64' : 'linux_x64';
  } else if (platform === PLATFORM_WINDOWS) {
    return arch === 'arm64' ? 'windows_arm64' : 'windows_x86';
  } else if (platform === PLATFORM_DARWIN) {
    // Only mac_x64 exists, with x86_64 binaries (even 4.11's 'ifw-mac-universal.7z'): they run via Rosetta on Apple Silicon
    return 'mac_x64';
  }
  throw `Unknown platform '${platform}'`;
}

// GET a URL as text. download.qt.io occasionally drops a request, so retry
// network errors and 5xx/429 responses a few times. Other 4xx fail right away.
export async function httpGet(
  url: string,
  maxAttempts = 3,
  timeoutMs = 30000
): Promise<string> {
  let lastError = '';
  for (let attempt = 1; attempt <= maxAttempts; ++attempt) {
    let retryable = true;
    try {
      // Without a timeout, a stalled connection only fails after undici's default 300s
      const response = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (response.ok) {
        return await response.text();
      }
      lastError = `HTTP ${response.status} ${response.statusText}`;
      // Release the connection: an unread body keeps it open until garbage collected
      await response.body?.cancel();
      retryable = response.status >= 500 || response.status === 429;
    } catch (error) {
      // fetch throws 'fetch failed', with the actual reason (eg ECONNREFUSED) in its cause
      const cause = (error as {cause?: unknown}).cause;
      lastError = errorMessage(cause ?? error);
    }
    if (!retryable || attempt === maxAttempts) {
      break;
    }
    core.warning(
      `Request to '${url}' failed (${lastError}), attempt ${attempt} of ${maxAttempts}, retrying`
    );
    await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
  }
  throw `Failed request to '${url}': ${lastError}`;
}

// Extract the 'tools_ifw_XYZ' folder names from an online repository directory listing
export function parseIfwFolders(html: string): string[] {
  const $ = cheerio.load(html);
  const folders: string[] = [];
  // Any link to a tools_ifw_XYZ/ folder (don't rely on the table structure: eg htmlparser2 adds no implicit <tbody>)
  $('a[href]').each((i, elem) => {
    const href = $(elem).attr('href');
    const m = href?.match(/^(tools_ifw_\d+)\/$/);
    if (m) {
      folders.push(m[1]);
    }
  });
  return folders;
}

// Returns the 'tools_ifw_XYZ' folder names available for this OS folder
export async function listIfwFolders(osFolder: string): Promise<string[]> {
  return parseIfwFolders(await httpGet(`${ONLINE_REPO_URL}${osFolder}/ifw/`));
}

// Info about the single package listed in a tools_ifw_XYZ/Updates.xml
export interface IIfwPackage {
  folder: string; // eg 'tools_ifw_411'
  name: string; // eg 'qt.tools.ifw.411'
  fullVersion: string; // eg '4.11.1-0-202612021339'
  version: semver.SemVer; // eg 4.11.1
  archive: string; // eg 'ifw-linux-x64.7z'
}

// Parse the first <PackageUpdate> of an Updates.xml. Returns null if it can't
export function parseIfwPackage(
  xml: string,
  folder: string
): IIfwPackage | null {
  const $ = cheerio.load(xml, {xml: true});
  const pkg = $('Updates > PackageUpdate').first();
  const name = pkg.children('Name').text().trim();
  const fullVersion = pkg.children('Version').text().trim();
  const archive = pkg.children('DownloadableArchives').text().trim();
  const version = semver.coerce(fullVersion);
  if (!name || !fullVersion || !archive || version == null) {
    return null;
  }
  return {folder, name, fullVersion, version, archive};
}

export async function getIfwPackage(
  osFolder: string,
  folder: string
): Promise<IIfwPackage> {
  const updatesUrl = `${ONLINE_REPO_URL}${osFolder}/ifw/${folder}/Updates.xml`;
  const pkg = parseIfwPackage(await httpGet(updatesUrl), folder);
  if (pkg == null) {
    throw `Could not parse package info from '${updatesUrl}'`;
  }
  return pkg;
}

// Skip (with a warning) any folder we can't read, eg a new version being uploaded,
// so that one broken folder doesn't make every version unavailable
export async function getIfwPackages(
  osFolder: string,
  folders: string[],
  getPackage: typeof getIfwPackage = getIfwPackage
): Promise<IIfwPackage[]> {
  const results = await Promise.allSettled(
    folders.map(async folder => getPackage(osFolder, folder))
  );
  const packages: IIfwPackage[] = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      packages.push(result.value);
    } else {
      core.warning(`Skipping '${folders[i]}': ${errorMessage(result.reason)}`);
    }
  });
  if (packages.length === 0) {
    throw `Could not read any QtIFW version for '${osFolder}'`;
  }
  return packages;
}

export async function requestQtIndex(
  requestedVersion: string,
  platform: string = PLATFORM,
  arch: string = ARCH
): Promise<string> {
  const osFolder = getOnlineRepoOsFolder(platform, arch);
  const folders = await listIfwFolders(osFolder);
  const packages = await getIfwPackages(osFolder, folders);
  const versions = packages.map(p => p.version);

  const maxVersion = semver.maxSatisfying(versions, requestedVersion);
  if (maxVersion == null) {
    throw new Error(
      `Invalid version given: available versions for '${osFolder}' are: ${versions}`
    );
  }
  return maxVersion.version;
}

export interface IIfwArchive {
  version: string; // eg '4.11.1'
  url: string; // full URL to the .7z archive
  sha1: string; // SHA1 of the archive, from the '<archive>.sha1' file next to it
}

// The folder for a given version is tools_ifw_<MAJOR><MINOR>, eg 4.11.1 => tools_ifw_411
export function getIfwFolderForVersion(version: string): string {
  const v = semver.parse(version);
  if (v == null) {
    throw `Invalid version '${version}'`;
  }
  return `tools_ifw_${v.major}${v.minor}`;
}

export async function getArchiveLinkForSpecificVersion(
  requestedVersion: string,
  platform: string = PLATFORM,
  arch: string = ARCH
): Promise<IIfwArchive> {
  const osFolder = getOnlineRepoOsFolder(platform, arch);
  const folder = getIfwFolderForVersion(requestedVersion);
  const availableFolders = await listIfwFolders(osFolder);
  if (!availableFolders.includes(folder)) {
    throw `QtIFW ${requestedVersion} is not available for '${osFolder}' (available: ${availableFolders})`;
  }
  const pkg = await getIfwPackage(osFolder, folder);
  if (pkg.version.version !== requestedVersion) {
    throw `Requested version '${requestedVersion}' but '${osFolder}/ifw/${folder}' contains '${pkg.version.version}'`;
  }
  // eg: .../linux_x64/ifw/tools_ifw_411/qt.tools.ifw.411/4.11.1-0-202612021339ifw-linux-x64.7z
  const archiveUrl = `${ONLINE_REPO_URL}${osFolder}/ifw/${folder}/${pkg.name}/${pkg.fullVersion}${pkg.archive}`;
  core.info(`Archive link: ${archiveUrl}`);
  // Note: the <SHA1> in Updates.xml is the one of the meta.7z, not the archive
  const sha1 = (await httpGet(`${archiveUrl}.sha1`)).trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{40}$/.test(sha1)) {
    throw `Invalid SHA1 '${sha1}' from '${archiveUrl}.sha1'`;
  }
  return {version: pkg.version.version, url: archiveUrl, sha1};
}
