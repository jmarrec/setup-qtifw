import * as core from '@actions/core';
import * as findQtIFW from './find-qtifw';
import * as installQtIFW from './install-qtifw';
import {ARCH, PLATFORM} from './utils';

async function run(): Promise<void> {
  try {
    const version: string = core.getInput('qtifw-version');
    core.info(`Requested qtifw-version '${version}'`); // note: core.debug is only output if you set the secret `ACTIONS_RUNNER_DEBUG` to true

    core.debug(new Date().toTimeString());
    const qtIfwVersion: string = await findQtIFW.requestQtIndex(version);
    core.setOutput('qtifw-version', qtIfwVersion);

    core.info(`QtIFW Version Selected: ${qtIfwVersion}`);

    const archive = await findQtIFW.getArchiveLinkForSpecificVersion(
      qtIfwVersion,
      PLATFORM,
      ARCH
    );
    const installerLink = archive.url;

    core.info(`QtIFW Link: ${installerLink}`);

    core.info('System deps');
    await installQtIFW.installRequiredSystemDeps();

    core.info('Launching install');
    await installQtIFW.installQtIFW(installerLink);
  } catch (err: any) {
    core.setFailed(err.message);
  }
}

run();
