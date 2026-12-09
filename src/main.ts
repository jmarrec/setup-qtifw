import * as core from '@actions/core';
import * as findQtIFW from './find-qtifw.js';
import * as installQtIFW from './install-qtifw.js';
import {ARCH, PLATFORM, errorMessage} from './utils.js';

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
    core.info(`QtIFW Link: ${archive.url}`);
    core.setOutput('qtifw-archive-url', archive.url);

    core.info('System deps');
    await installQtIFW.installRequiredSystemDeps();

    core.info('Launching install');
    await installQtIFW.installQtIFW(archive);
  } catch (err) {
    // Most of our errors are thrown as strings, which have no .message
    core.setFailed(errorMessage(err));
  }
}

run();
