import * as core from '@actions/core';
import * as semver from 'semver';
import axios, {AxiosResponse, AxiosError} from 'axios';
import cheerio from 'cheerio';
// import {AxiosResponse, AxiosError} from 'axios'

import {
  PLATFORM,
  ARCH,
  PLATFORM_WINDOWS,
  PLATFORM_DARWIN,
  PLATFORM_LINUX
} from './utils';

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
    // Only mac_x64 exists (4.11+ ships a universal binary there; older versions run via Rosetta)
    return 'mac_x64';
  }
  throw `Unknown platform '${platform}'`;
}

async function httpGet(url: string): Promise<string> {
  return axios
    .get(url, {responseType: 'text'})
    .then((response: AxiosResponse) => response.data)
    .catch((error: AxiosError) => {
      core.error(error);
      throw `Failed request to '${url}'`;
    });
}

// Returns the 'tools_ifw_XYZ' folder names available for this OS folder
export async function listIfwFolders(osFolder: string): Promise<string[]> {
  const indexUrl = `${ONLINE_REPO_URL}${osFolder}/ifw/`;
  const html = await httpGet(indexUrl);
  const $ = cheerio.load(html);
  const folders: string[] = [];
  $('table tbody tr td a').each((i, elem) => {
    const href = $(elem).attr('href');
    const m = href?.match(/^(tools_ifw_\d+)\/$/);
    if (m) {
      folders.push(m[1]);
    }
  });
  return folders;
}

// Info about the single package listed in a tools_ifw_XYZ/Updates.xml
export interface IIfwPackage {
  folder: string; // eg 'tools_ifw_411'
  name: string; // eg 'qt.tools.ifw.411'
  fullVersion: string; // eg '4.11.1-0-202612021339'
  version: semver.SemVer; // eg 4.11.1
  archive: string; // eg 'ifw-linux-x64.7z'
}

export async function getIfwPackage(
  osFolder: string,
  folder: string
): Promise<IIfwPackage> {
  const updatesUrl = `${ONLINE_REPO_URL}${osFolder}/ifw/${folder}/Updates.xml`;
  const xml = await httpGet(updatesUrl);
  const $ = cheerio.load(xml, {xmlMode: true});
  const pkg = $('Updates > PackageUpdate').first();
  const name = pkg.children('Name').text().trim();
  const fullVersion = pkg.children('Version').text().trim();
  const archive = pkg.children('DownloadableArchives').text().trim();
  const version = semver.coerce(fullVersion);
  if (!name || !fullVersion || !archive || version == null) {
    throw `Could not parse package info from '${updatesUrl}'`;
  }
  return {folder, name, fullVersion, version, archive};
}

export async function requestQtIndex(
  requestedVersion: string,
  platform: string = PLATFORM,
  arch: string = ARCH
): Promise<string> {
  const osFolder = getOnlineRepoOsFolder(platform, arch);
  const folders = await listIfwFolders(osFolder);
  const packages = await Promise.all(
    folders.map(async folder => getIfwPackage(osFolder, folder))
  );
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

interface IMirror {
  priority: number;
  url: string;
}

function filterOutUrl(url: string, alreadyTriedUrls?: string[]): boolean {
  if (alreadyTriedUrls === undefined) {
    return false;
  }

  let isUrlBlackListed: boolean = false;

  alreadyTriedUrls.forEach(blacklisted => {
    core.debug(`url=${url}, blacklisted=${blacklisted}`);
    if (url.toLowerCase().includes(blacklisted.toLowerCase())) {
      isUrlBlackListed = true;
      return;
    }
  });

  return isUrlBlackListed;
}

function isUrlBlackListed(url: string): boolean {
  const blacklisteds = [
    'mirrors.ocf.berkeley.edu',
    'mirrors.ustc.edu.cn',
    'mirrors.tuna.tsinghua.edu.cn',
    'mirrors.geekpie.club'
  ];

  return filterOutUrl(url, blacklisteds);
}

export async function getMirrorLinkForSpecificLink(
  originalUrl: string,
  alreadyTriedUrls?: string[]
): Promise<string> {
  const metaUrl = `${originalUrl}.meta4`;
  core.debug(`Trying to parse Meta4 file at ${metaUrl}`);

  let mirrors: IMirror[] = [];

  await axios
    .get(metaUrl)
    .then((response: AxiosResponse) => {
      const $ = cheerio.load(response.data, {
        normalizeWhitespace: true,
        xmlMode: true
      }); // Load the HTML string into cheerio

      // const mirorrurls = $('urn\\:ietf\\:params\\:xml\\:ns\\:metalink\\:url[@priority]');
      const mirorrurls = $('*url');

      mirorrurls.each((i, elem) => {
        const thisLink = $(elem).text();
        const thisPriority = $(elem).attr('priority');
        if (thisLink && thisPriority) {
          core.debug(`${thisPriority}, ${thisLink}`);
          if (isUrlBlackListed(thisLink)) {
            core.debug(`${thisLink} is blacklisted`);
          } else if (filterOutUrl(thisLink, alreadyTriedUrls)) {
            core.debug(`${thisLink} was already tried`);
          } else {
            mirrors.push({
              priority: +thisPriority,
              url: thisLink
            });
          }
        }
      });
    })
    .catch((error: AxiosError) => {
      // handle error
      core.error(error);
      throw `Failed request to '${metaUrl}'`;
    });

  if (mirrors.length == 0) {
    throw `Couldn't locate a single mirror on '${metaUrl}'`;
  }

  return mirrors.sort((a, b) => a.priority - b.priority)[0].url;
}
