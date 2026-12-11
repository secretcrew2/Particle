import {execFile} from 'node:child_process';
import {promises as fs} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);
const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

export const COMPILERS = {
  neutrino: 'https://github.com/secretcrew2/neutrino.git',
  positron: 'https://github.com/secretcrew2/positron.git',
};

export async function ensureCompilerRepos() {
  const compilerRoot = path.join(projectRoot, 'compilers');
  await fs.mkdir(compilerRoot, {recursive: true});

  for (const [name, url] of Object.entries(COMPILERS)) {
    const repoDir = path.join(compilerRoot, name);
    try {
      await fs.access(repoDir);
    } catch {
      await execFileAsync('git', ['clone', url, repoDir], {cwd: compilerRoot});
    }

    const packageJson = path.join(repoDir, 'package.json');
    let packageText;
    try { packageText = await fs.readFile(packageJson, 'utf8'); }
    catch (error) { if (error?.code === 'ENOENT') continue; throw error; }

    const lockText = await fs.readFile(path.join(repoDir, 'package-lock.json'), 'utf8').catch(() => '');
    const fingerprint = createHash('sha256').update(packageText).update(lockText).digest('hex');
    const markerPath = path.join(repoDir, '.framescript-dependencies-installed');
    const installedFingerprint = await fs.readFile(markerPath, 'utf8').catch(() => '');
    if (installedFingerprint !== fingerprint) {
      await execFileAsync(npmCommand, ['--prefix', repoDir, 'install'], {
        cwd: projectRoot,
        shell: process.platform === 'win32',
      });
      const updatedLock = await fs.readFile(path.join(repoDir, 'package-lock.json'), 'utf8').catch(() => '');
      const updatedFingerprint = createHash('sha256').update(packageText).update(updatedLock).digest('hex');
      await fs.writeFile(markerPath, updatedFingerprint);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await ensureCompilerRepos();
}
