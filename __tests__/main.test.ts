import {expect, it, test} from 'vitest';
import * as findQtIFW from '../src/find-qtifw.js';
import * as installQtIFW from '../src/install-qtifw.js';
import {errorMessage} from '../src/utils.js';

import * as path from 'path';
import {fileURLToPath} from 'url';
import * as fs from 'fs';
import * as os from 'os';
import * as http from 'http';
import * as net from 'net';
import * as semver from 'semver';

const DIRNAME = path.dirname(fileURLToPath(import.meta.url));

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

const FIXTURES = path.join(DIRNAME, 'fixtures');

test('parseIfwFolders (offline)', () => {
  // Real listing of linux_x64/ifw/ as of 2026-12
  const html = fs.readFileSync(path.join(FIXTURES, 'ifw-listing.html'), 'utf8');
  expect(findQtIFW.parseIfwFolders(html)).toEqual([
    'tools_ifw_411',
    'tools_ifw_410',
    'tools_ifw_49',
    'tools_ifw_48',
    'tools_ifw_47'
  ]);
  expect(findQtIFW.parseIfwFolders('<html><body>nope</body></html>')).toEqual(
    []
  );
});

test.each([
  ['tools_ifw_47', 'qt.tools.ifw.47', '4.7.0-0-202402231255', '4.7.0'],
  ['tools_ifw_411', 'qt.tools.ifw.411', '4.11.1-0-202612021339', '4.11.1']
])('parseIfwPackage %s (offline)', (folder, name, fullVersion, version) => {
  // 4.7 has no <Operations>, 4.11 has one
  const xml = fs.readFileSync(
    path.join(FIXTURES, `Updates-${folder}.xml`),
    'utf8'
  );
  const pkg = findQtIFW.parseIfwPackage(xml, folder);
  expect(pkg).not.toBeNull();
  expect(pkg?.folder).toEqual(folder);
  expect(pkg?.name).toEqual(name);
  expect(pkg?.fullVersion).toEqual(fullVersion);
  expect(pkg?.version.version).toEqual(version);
  expect(pkg?.archive).toEqual('ifw-linux-x64.7z');
});

test('parseIfwPackage returns null on unexpected content', () => {
  expect(findQtIFW.parseIfwPackage('<Updates></Updates>', 'x')).toBeNull();
  expect(findQtIFW.parseIfwPackage('not xml at all', 'x')).toBeNull();
});

test('listIfwFolders', async () => {
  const folders = await findQtIFW.listIfwFolders('linux_x64');
  expect(folders).toEqual(
    expect.arrayContaining(['tools_ifw_47', 'tools_ifw_48', 'tools_ifw_411'])
  );
});

test('getIfwPackages skips folders that fail', async () => {
  const fakeGetPackage = async (osFolder: string, folder: string) => {
    if (folder === 'tools_ifw_412') {
      throw `Failed request to '.../${folder}/Updates.xml': HTTP 404 Not Found`;
    }
    return findQtIFW.parseIfwPackage(
      fs.readFileSync(path.join(FIXTURES, `Updates-${folder}.xml`), 'utf8'),
      folder
    ) as findQtIFW.IIfwPackage;
  };
  const packages = await findQtIFW.getIfwPackages(
    'linux_x64',
    ['tools_ifw_47', 'tools_ifw_411', 'tools_ifw_412'],
    fakeGetPackage
  );
  expect(packages.map(p => p.folder)).toEqual([
    'tools_ifw_47',
    'tools_ifw_411'
  ]);

  // But fail if nothing could be read
  await expect(
    findQtIFW.getIfwPackages('linux_x64', ['tools_ifw_412'], fakeGetPackage)
  ).rejects.toMatch(/Could not read any QtIFW version for 'linux_x64'/);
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

test('httpGet does not retry on a 404', async () => {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    res.writeHead(404).end('not here');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  try {
    await expect(
      findQtIFW.httpGet(`http://127.0.0.1:${port}/`)
    ).rejects.toMatch(/Failed request to .*: HTTP 404/);
    expect(requests).toEqual(1);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('httpGet retries on a 503', async () => {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    if (requests === 1) {
      res.writeHead(503).end('busy');
    } else {
      res.writeHead(200).end('ok');
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  try {
    expect(await findQtIFW.httpGet(`http://127.0.0.1:${port}/`)).toEqual('ok');
    expect(requests).toEqual(2);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('httpGet retries then fails on network errors', async () => {
  // Grab a free port, then close it so the connection is refused
  const server = net.createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  await new Promise(resolve => server.close(resolve));

  const start = Date.now();
  await expect(
    findQtIFW.httpGet(`http://127.0.0.1:${port}/`, 2)
  ).rejects.toMatch(/Failed request to .*: .*ECONNREFUSED/);
  // One retry, after a 1s delay
  expect(Date.now() - start).toBeGreaterThanOrEqual(1000);
});

test('httpGet times out on a stalled connection', async () => {
  // Accept connections but never answer
  const sockets: net.Socket[] = [];
  const server = net.createServer(socket => sockets.push(socket));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  try {
    await expect(
      findQtIFW.httpGet(`http://127.0.0.1:${port}/`, 1, 200)
    ).rejects.toMatch(/Failed request to .*: .*timeout/i);
  } finally {
    // close() waits for open connections: destroy them first
    sockets.forEach(socket => socket.destroy());
    await new Promise(resolve => server.close(resolve));
  }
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
  const resp = await fetch(res.url, {method: 'HEAD'});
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

test('errorMessage handles Error objects and plain strings', () => {
  expect(errorMessage(new Error('boom'))).toEqual('boom');
  // We throw plain strings in places: those have no .message
  expect(errorMessage('plain string')).toEqual('plain string');
});
