import * as findQtIFW from '../src/find-qtifw';
import * as installQtIFW from '../src/install-qtifw';
import {IS_WINDOWS, IS_DARWIN, IS_LINUX, ARCH} from '../src/utils';

import * as httpm from '@actions/http-client';
import * as core from '@actions/core';

import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import * as semver from 'semver';
import axios from 'axios';

test('Split a path', () => {
  const link =
    'http://download.qt.io/official_releases/qt-installer-framework/3.1.1/QtInstallerFramework-linux-x64.run';
  console.log(path.basename(link));
});

test('getOnlineRepoOsFolder', () => {
  expect(findQtIFW.getOnlineRepoOsFolder('linux', 'x64')).toEqual('linux_x64');
  expect(findQtIFW.getOnlineRepoOsFolder('linux', 'arm64')).toEqual(
    'linux_arm64'
  );
  expect(findQtIFW.getOnlineRepoOsFolder('win32', 'x64')).toEqual(
    'windows_x86'
  );
  expect(findQtIFW.getOnlineRepoOsFolder('win32', 'arm64')).toEqual(
    'windows_arm64'
  );
  expect(findQtIFW.getOnlineRepoOsFolder('darwin', 'x64')).toEqual('mac_x64');
  expect(findQtIFW.getOnlineRepoOsFolder('darwin', 'arm64')).toEqual('mac_x64');
  expect(() => findQtIFW.getOnlineRepoOsFolder('aix', 'x64')).toThrow();
});

test('listIfwFolders', async () => {
  const folders = await findQtIFW.listIfwFolders('linux_x64');
  expect(folders).toEqual(
    expect.arrayContaining(['tools_ifw_47', 'tools_ifw_48', 'tools_ifw_411'])
  );
});

test('getIfwPackage', async () => {
  const pkg = await findQtIFW.getIfwPackage('linux_x64', 'tools_ifw_48');
  expect(pkg.name).toEqual('qt.tools.ifw.48');
  expect(pkg.version.version).toEqual('4.8.1');
  expect(pkg.fullVersion).toMatch(/^4\.8\.1-0-\d+$/);
  expect(pkg.archive).toEqual('ifw-linux-x64.7z');
});

test('A Major is found', async () => {
  const qtifwindex: string = await findQtIFW.requestQtIndex(
    '4.x',
    'linux',
    'x64'
  );
  // Will move as Qt releases new versions
  expect(semver.gte(qtifwindex, '4.11.1')).toBe(true);
});

test('A major.minor is found', async () => {
  const qtifwindex: string = await findQtIFW.requestQtIndex(
    '4.8',
    'linux',
    'x64'
  );
  expect(qtifwindex).toEqual('4.8.1');
});

test('A major.minor.patch is found', async () => {
  const qtifwindex: string = await findQtIFW.requestQtIndex(
    '4.7.0',
    'linux',
    'x64'
  );
  expect(qtifwindex).toEqual('4.7.0');
});

test('Windows arm64 has no 4.7', async () => {
  await expect(
    findQtIFW.requestQtIndex('4.7', 'win32', 'arm64')
  ).rejects.toThrow(/available versions for 'windows_arm64' are/);
});

test('Linux arm64 pre-4.7 fails gracefully', async () => {
  await expect(
    findQtIFW.requestQtIndex('4.6', 'linux', 'arm64')
  ).rejects.toThrow(
    /Invalid version given: available versions for 'linux_arm64' are: \d/
  );
});

it('should test async errors', async () => {
  await expect(findQtIFW.requestQtIndex('3.178.1', 'linux', 'x64'))
    .rejects // At least two versions should have been found online
    .toThrow(
      /Invalid version given: available versions for 'linux_x64' are: \d.{10,}/
    );
});

test('getIfwFolderForVersion', () => {
  expect(findQtIFW.getIfwFolderForVersion('4.11.1')).toEqual('tools_ifw_411');
  expect(findQtIFW.getIfwFolderForVersion('4.8.1')).toEqual('tools_ifw_48');
  expect(() => findQtIFW.getIfwFolderForVersion('4.x')).toThrow();
});

const ROOT = 'https://download.qt.io/online/qtsdkrepository/';

test.each([
  [
    'linux',
    'x64',
    '4.8.1',
    'linux_x64/ifw/tools_ifw_48/qt.tools.ifw.48/4.8.1-0-',
    'ifw-linux-x64.7z'
  ],
  [
    'linux',
    'arm64',
    '4.7.0',
    'linux_arm64/ifw/tools_ifw_47/qt.tools.ifw.47/4.7.0-0-',
    'ifw-linux-arm64.7z'
  ],
  [
    'win32',
    'x64',
    '4.10.0',
    'windows_x86/ifw/tools_ifw_410/qt.tools.ifw.410/4.10.0-0-',
    'ifw-win-x64.7z'
  ],
  [
    'win32',
    'arm64',
    '4.8.1',
    'windows_arm64/ifw/tools_ifw_48/qt.tools.ifw.48/4.8.1-0-',
    'ifw-win-arm64.7z'
  ],
  [
    'darwin',
    'x64',
    '4.9.0',
    'mac_x64/ifw/tools_ifw_49/qt.tools.ifw.49/4.9.0-0-',
    'ifw-mac-x64.7z'
  ],
  [
    'darwin',
    'arm64',
    '4.11.1',
    'mac_x64/ifw/tools_ifw_411/qt.tools.ifw.411/4.11.1-0-',
    'ifw-mac-universal.7z'
  ]
])(
  'getArchiveLinkForSpecificVersion %s %s %s',
  async (platform, arch, version, prefix, archive) => {
    const res = await findQtIFW.getArchiveLinkForSpecificVersion(
      version,
      platform,
      arch
    );
    expect(res.version).toEqual(version);
    expect(res.url.startsWith(`${ROOT}${prefix}`)).toBe(true);
    expect(res.url.endsWith(archive)).toBe(true);
    expect(res.sha1).toMatch(/^[0-9a-f]{40}$/);
  }
);

test('getArchiveLinkForSpecificVersion SHA1 is the archive one', async () => {
  const res = await findQtIFW.getArchiveLinkForSpecificVersion(
    '4.8.1',
    'linux',
    'x64'
  );
  // Not the <SHA1> from Updates.xml, which is for the meta.7z
  expect(res.sha1).toEqual('6f429872b86d4cd2dee329b978ee0208ed0af6c3');
});

test('getArchiveLinkForSpecificVersion URL actually exists', async () => {
  const res = await findQtIFW.getArchiveLinkForSpecificVersion(
    '4.8.1',
    'linux',
    'x64'
  );
  const resp = await axios.head(res.url);
  expect(resp.status).toEqual(200);
});

test('getArchiveLinkForSpecificVersion version not available for platform', async () => {
  await expect(
    findQtIFW.getArchiveLinkForSpecificVersion('4.7.0', 'win32', 'arm64')
  ).rejects.toMatch(
    /QtIFW 4\.7\.0 is not available for 'windows_arm64' \(available: .*tools_ifw_48/
  );
});

test('getArchiveLinkForSpecificVersion wrong patch version', async () => {
  await expect(
    findQtIFW.getArchiveLinkForSpecificVersion('4.8.0', 'linux', 'x64')
  ).rejects.toMatch(/contains '4\.8\.1'/);
});

// TODO: As of 2021-11-17, the .meta4 file appears to no longer be a simple
// metalink XML file. Rather, it ends up being the size of the package...
/*
test('Parse Meta Url', async () => {
  const originalUrl =
    'https://download.qt.io/official_releases/qt-installer-framework/4.1.1/QtInstallerFramework-linux-x64-4.1.1.run';
  const link: string = await findQtIFW.getMirrorLinkForSpecificLink(
    originalUrl
  );
  await expect(link).toMatch(/\.run/);
  await expect(link).toEqual(expect.not.stringMatching('download.qt.io'));

  const alreadyTried = [link];
  const link2: string = await findQtIFW.getMirrorLinkForSpecificLink(
    originalUrl,
    alreadyTried
  );

  await expect(link2).toMatch(/\.run/);
  await expect(link2).toEqual(expect.not.stringMatching('download.qt.io'));
  await expect(link2).toEqual(expect.not.stringContaining(link));
});
*/

/*
test('Redirects test bed', async () => {
  const url =
    'https://download.qt.io/official_releases/qt-installer-framework/4.1.1/QtInstallerFramework-linux-x64-4.1.1.run';

  const userAgent = "IT'S ME!";

  const connectionTimeout = 100;

  // Get the response headers
  const http = new httpm.HttpClient(userAgent, [], {
    allowRetries: false,
    allowRedirects: false,
    allowRedirectDowngrade: false,
    socketTimeout: connectionTimeout // miliseconds
  });

  const response: httpm.HttpClientResponse = await http.get(url);
  const statusCode = response.message.statusCode;
  if (!statusCode) {
    throw Error;
  }
  // Redirect
  if (statusCode > 300 && statusCode < 309) {
    const location = response.message.headers.location || '';
    core.error(`Asked to redirect ${statusCode} to ${location}`);
  } else {
    core.error(
      `Failed to download from "${url}". Code(${response.message.statusCode}) Message(${response.message.statusMessage})`
    );
  }
});

test('Try a fast and a slow mirror to figure out the connectionTimeOut', async () => {
  const urlPath =
    'official_releases/qt-installer-framework/4.1.1/installer-framework-opensource-src-4.1.1.tar.xz';
  const fastUrl = `http://www.mirrorservice.org/sites/download.qt-project.org/${urlPath}`;
  const slowUrl = 'https://mirrors.tuna.tsinghua.edu.cn/qt/${urlPath}';

  const userAgent = "IT'S ME!";

  const connectionTimeout = 500;

  // Get the response headers
  const http = new httpm.HttpClient(userAgent, [], {
    allowRetries: false,
    allowRedirects: false,
    allowRedirectDowngrade: false,
    socketTimeout: connectionTimeout // miliseconds
  });

  let message;
  try {
    await http.get(fastUrl);
  } catch (error) {
    message = error.message;
  }
  expect(message).toBeUndefined();

  //await expect(http.get(slowUrl)).rejects.toThrow();

  try {
    await http.get(slowUrl);
  } catch (error) {
    message = error.message;
  }
  expect(message).toMatch(/timeout/i);
});

test('Try a fast and a slow mirror with HEAD', async () => {
  const urlPath =
    'official_releases/qt-installer-framework/4.1.1/installer-framework-opensource-src-4.1.1.tar.xz';
  const fastUrl = `http://www.mirrorservice.org/sites/download.qt-project.org/${urlPath}`;
  const slowUrl = 'https://mirrors.tuna.tsinghua.edu.cn/qt/${urlPath}';

  const userAgent = "IT'S ME!";

  const connectionTimeout = 500;

  // Get the response headers
  const http = new httpm.HttpClient(userAgent, [], {
    allowRetries: false,
    allowRedirects: false,
    allowRedirectDowngrade: false,
    socketTimeout: connectionTimeout // miliseconds
  });

  let message;
  try {
    const response = await http.head(fastUrl);
    core.info(`${response.message.statusCode}, ${response.message.headers}`);
  } catch (error) {
    message = error.message;
  }
  expect(message).toBeUndefined();

  //await expect(http.get(slowUrl)).rejects.toThrow();

  try {
    const response = await http.head(slowUrl);
    core.info(`${response.message.statusCode}, ${response.message.headers}`);
  } catch (error) {
    message = error.message;
  }
  expect(message).toMatch(/timeout/i);

  const url =
    'https://download.qt.io/official_releases/qt-installer-framework/4.1.1/QtInstallerFramework-linux-x64-4.1.1.run';
  const response: httpm.HttpClientResponse = await http.head(url);
  const statusCode = response.message.statusCode;
  if (!statusCode) {
    throw Error;
  }
  // Redirect
  if (statusCode > 300 && statusCode < 309) {
    const location = response.message.headers.location || '';
    core.error(`HEAD: Asked to redirect ${statusCode} to ${location}`);
  } else {
    core.error(
      `Failed to download from "${url}". Code(${response.message.statusCode}) Message(${response.message.statusMessage})`
    );
  }
});
*/

test('sha1sum', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtifw-'));
  try {
    const tmpFile = path.join(root, 'hello.txt');
    fs.writeFileSync(tmpFile, 'hello\n');
    // echo hello | sha1sum
    expect(await installQtIFW.sha1sum(tmpFile)).toEqual(
      'f572d396fae9206628714fb2ce00f72e94f2258f'
    );
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test.each([
  ['bin'],
  [path.join('Tools', 'QtInstallerFramework', '4.8', 'bin')]
])('findBinDir finds %s', binSubDir => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtifw-'));
  try {
    const binDir = path.join(root, binSubDir);
    fs.mkdirSync(binDir, {recursive: true});
    // A decoy 'bin' without binarycreator in it, which should be skipped
    fs.mkdirSync(path.join(root, 'examples', 'bin'), {recursive: true});
    const exe = process.platform === 'win32' ? '.exe' : '';
    fs.writeFileSync(path.join(binDir, `binarycreator${exe}`), '');
    expect(installQtIFW.findBinDir(root)).toEqual(binDir);
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('findBinDir returns null when not found', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qtifw-'));
  try {
    expect(installQtIFW.findBinDir(root)).toBeNull();
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});
