import dotenv from 'dotenv';
import express from 'express';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {ensureCompilerRepos} from './setup.mjs';

dotenv.config({path: ['.env.local', '.env']});

const root = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(process.env.WORKSPACE_ROOT || path.join(root, 'workspaces'));
const compilerDirs = {
  neutrino: path.join(root, 'compilers', 'neutrino'),
  positron: path.join(root, 'compilers', 'positron'),
};
const app = express();
const port = Number(process.env.PORT || 4000);
const host = process.env.HOST || '0.0.0.0';
const hyperframesCacheRoot = path.join(root, 'compilers', '.hyperframes-cache');
const jobOperationQueues = new Map();
const allowedOrigins = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  ...(process.env.CORS_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean),
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/healthz', (_req, res) => res.json({status: 'ok'}));

function parseMultipart(buffer, boundary) {
  const parts = new Map();
  const delimiter = Buffer.from(`--${boundary}`);
  let cursor = buffer.indexOf(delimiter);
  while (cursor !== -1) {
    cursor += delimiter.length;
    if (buffer.subarray(cursor, cursor + 2).toString() === '--') break;
    if (buffer.subarray(cursor, cursor + 2).toString() === '\r\n') cursor += 2;
    const headerEnd = buffer.indexOf(Buffer.from('\r\n\r\n'), cursor);
    if (headerEnd === -1) break;
    const headers = buffer.subarray(cursor, headerEnd).toString('utf8');
    const next = buffer.indexOf(delimiter, headerEnd + 4);
    if (next === -1) break;
    let dataEnd = next;
    if (buffer.subarray(dataEnd - 2, dataEnd).toString() === '\r\n') dataEnd -= 2;
    const disposition = headers.match(/content-disposition:\s*form-data;([^\r\n]+)/i)?.[1] ?? '';
    const field = disposition.match(/name="([^"]+)"/)?.[1];
    const filename = disposition.match(/filename="([^"]*)"/)?.[1];
    if (field) parts.set(field, {filename, data: buffer.subarray(headerEnd + 4, dataEnd)});
    cursor = next;
  }
  return parts;
}

function runCompiler(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve({stdout, stderr});
      else reject(new Error(`Compiler exited with code ${code}. ${stderr || stdout}`));
    });
  });
}

function withJobOperationLock(jobId, operation) {
  const previous = jobOperationQueues.get(jobId) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  jobOperationQueues.set(jobId, current);
  return current.finally(() => {
    if (jobOperationQueues.get(jobId) === current) jobOperationQueues.delete(jobId);
  });
}

function runHyperframes(args, cwd, jobId) {
  const npmCache = path.join(hyperframesCacheRoot, jobId);
  const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['--yes', 'hyperframes', ...args], {
      cwd,
      env: {...process.env, npm_config_cache: npmCache},
      windowsHide: true,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) resolve({stdout, stderr});
      else reject(new Error(`HyperFrames CLI exited with code ${code}. ${stderr || stdout}`));
    });
  });
}

function getJobWorkspace(jobId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    throw new Error('Invalid job ID.');
  }
  return path.join(workspaceRoot, jobId);
}

async function listPngFiles(directory, relative = '') {
  let entries;
  try { entries = await fs.readdir(path.join(directory, relative), {withFileTypes: true}); }
  catch (error) { if (error?.code === 'ENOENT') return []; throw error; }
  const files = [];
  for (const entry of entries) {
    const childRelative = path.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await listPngFiles(directory, childRelative));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) files.push(childRelative);
  }
  return files.sort((a, b) => a.localeCompare(b, undefined, {numeric: true}));
}

async function addPreviewPlaybackBridge(previewPath) {
  const html = await fs.readFile(previewPath, 'utf8');
  if (html.includes('framescript-preview-bridge')) return;
  const bridge = `<script id="framescript-preview-bridge">
    (() => {
      let pendingSeek = null;
      let attempts = 0;
      const notifyParent = (type, message) => {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({channel: "framescript-preview", type, message}, "*");
        }
      };
      const applyPendingSeek = () => {
        if (window.__previewCompositionsError) {
          notifyParent("error", window.__previewCompositionsError);
          return;
        }
        if (window.__previewCompositionsReady && !window.__previewCompositionsMounted) {
          if (attempts++ < 400) window.setTimeout(applyPendingSeek, 50);
          else notifyParent("error", "The composition layers did not finish loading. Check the generated HTML and browser console.");
          return;
        }
        const seconds = pendingSeek;
        const seek = typeof window.seekTo === "function"
          ? window.seekTo
          : typeof window.renderAtTime === "function"
            ? window.renderAtTime
            : null;
        if (seek && seconds !== null) {
          pendingSeek = null;
          seek(seconds);
        }
        if (seek) {
          if (typeof window.__previewCompositionsMounted === "boolean" && !window.__previewCompositionsMounted) {
            if (attempts++ < 400) window.setTimeout(applyPendingSeek, 50);
            else notifyParent("error", "The composition layers did not finish loading. Check the generated HTML and browser console.");
            return;
          }
          notifyParent("ready");
        } else if (attempts++ < 400) {
          window.setTimeout(applyPendingSeek, 50);
        } else {
          notifyParent("error", "The composition timeline did not initialize. Check the generated HTML and browser console.");
        }
      };
      window.addEventListener("message", (event) => {
        const data = event.data;
        if (data?.channel !== "framescript-preview" || data?.type !== "seek") return;
        const seconds = Number(data.seconds);
        if (!Number.isFinite(seconds)) return;
        pendingSeek = Math.max(0, seconds);
        attempts = 0;
        applyPendingSeek();
      });
      window.addEventListener("error", (event) => {
        if (event instanceof ErrorEvent && event.message) notifyParent("error", event.message);
      });
      window.addEventListener("unhandledrejection", (event) => {
        const message = event.reason instanceof Error ? event.reason.message : String(event.reason ?? "Composition script failed.");
        notifyParent("error", message);
      });
      pendingSeek = Number(new URLSearchParams(window.location.search).get("t") || 4.2);
      applyPendingSeek();
    })();
  </script>`;
  const closeBody = html.toLowerCase().lastIndexOf('</body>');
  const updated = closeBody < 0 ? `${html}${bridge}` : `${html.slice(0, closeBody)}${bridge}${html.slice(closeBody)}`;
  await fs.writeFile(previewPath, updated);
}

async function loadSceneObject(scenePath) {
  const source = await fs.readFile(scenePath, 'utf8');
  try {
    const parsed = JSON.parse(source);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // Scene files are commonly static `export default { ... }` modules.
  }
  const moduleUrl = `${pathToFileURL(scenePath).href}?job=${randomUUID()}`;
  const imported = await import(moduleUrl);
  const value = imported.default ?? imported.scene ?? imported;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('scene.mjs must export a scene object.');
  }
  return JSON.parse(JSON.stringify(value));
}

app.post('/api/compile', express.raw({type: 'multipart/form-data', limit: '1gb'}), async (req, res) => {
  try {
    const boundary = req.headers['content-type']?.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!boundary || !Buffer.isBuffer(req.body)) throw new Error('Expected multipart/form-data.');
    const parts = parseMultipart(req.body, boundary[1] || boundary[2]);
    const compiler = parts.get('compiler')?.data.toString('utf8').trim();
    if (!Object.hasOwn(compilerDirs, compiler)) throw new Error('compiler must be "neutrino" or "positron".');
    const scene = parts.get('scene');
    const subtitles = parts.get('subtitles');
    const voiceover = parts.get('voiceover');
    if (!scene || !subtitles || !voiceover) throw new Error('Upload scene, subtitles, and voiceover files.');

    const jobId = randomUUID();
    const workspace = path.join(workspaceRoot, jobId);
    const assets = path.join(workspace, 'assets');
    await fs.mkdir(assets, {recursive: true});
    const scenePath = path.join(workspace, 'scene.mjs');
    await fs.writeFile(scenePath, scene.data);
    await fs.writeFile(path.join(workspace, 'subtitles.srt'), subtitles.data);
    const ext = path.extname(voiceover.filename || '').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.audio';
    const audioRel = `assets/voiceover${ext}`;
    await fs.writeFile(path.join(assets, `voiceover${ext}`), voiceover.data);

    const sceneObject = await loadSceneObject(scenePath);
    if (compiler === 'neutrino') sceneObject.audio = audioRel;
    else sceneObject.audio = {...(typeof sceneObject.audio === 'object' ? sceneObject.audio : {}), src: audioRel};
    const compilerScenePath = compiler === 'neutrino'
      ? path.join(workspace, 'scene-input.json')
      : path.join(workspace, 'scene-compiled.mjs');
    const compilerSceneSource = compiler === 'neutrino'
      ? `${JSON.stringify(sceneObject, null, 2)}\n`
      : `export default ${JSON.stringify(sceneObject)};\n`;
    await fs.writeFile(compilerScenePath, compilerSceneSource);

    const repo = compilerDirs[compiler];
    const entry = path.join(repo, 'compile-lsv.mjs');
    await fs.access(entry);
    const args = compiler === 'neutrino'
      ? [entry, 'scene-input.json', 'subtitles.srt', '--out', '.']
      : [entry, 'scene-compiled.mjs', 'subtitles.srt', '--html', 'index.html'];
    const {stdout, stderr} = await runCompiler(process.execPath, args, workspace);

    if (compiler === 'neutrino') {
      for (const resource of ['styles', 'scripts']) {
        const sourceDir = path.join(repo, resource);
        try { await fs.cp(sourceDir, path.join(workspace, resource), {recursive: true}); }
        catch (error) { if (error?.code !== 'ENOENT') throw error; }
      }
    } else {
      // Positron's generated composition imports its runtime modules and KaTeX
      // fonts from the project root, so make those resources part of this job.
      // Keep any user-uploaded files when compiler and job assets share a name.
      for (const resource of ['src', 'fonts', 'assets']) {
        const sourceDir = path.join(repo, resource);
        try {
          await fs.cp(sourceDir, path.join(workspace, resource), {
            recursive: true,
            force: false,
            errorOnExist: false,
          });
        } catch (error) { if (error?.code !== 'ENOENT') throw error; }
      }
    }
    const previewPath = path.join(workspace, 'index.html');
    await fs.access(previewPath);
    await addPreviewPlaybackBridge(previewPath);
    const compiledHtml = await fs.readFile(previewPath, 'utf8');
    const duration = Number(compiledHtml.match(/data-duration=["']([\d.]+)["']/i)?.[1]) || 0;
    const aspectRatio = compiler === 'neutrino' ? '9:16' : '16:9';
    res.json({
      jobId,
      previewUrl: `${req.protocol}://${req.get('host')}/workspaces/${jobId}/index.html`,
      type: 'html',
      aspectRatio,
      duration,
      log: `${stdout}${stderr}`.trim(),
    });
  } catch (error) {
    res.status(400).json({error: error instanceof Error ? error.message : 'Compilation failed.'});
  }
});

app.post('/api/jobs/:jobId/render', express.json(), async (req, res) => {
  try {
    const jobId = req.params.jobId;
    const workspace = getJobWorkspace(jobId);
    await fs.access(path.join(workspace, 'index.html'));
    const quality = ['draft', 'looks', 'delivery'].includes(req.body?.quality) ? req.body.quality : 'looks';
    const outputName = `render-${randomUUID()}.mp4`;
    const outputRelative = path.join('renders', outputName);
    await fs.mkdir(path.join(workspace, 'renders'), {recursive: true});
    const {stdout, stderr} = await withJobOperationLock(jobId, () => runHyperframes(
      ['render', '--quality', quality, '--output', outputRelative], workspace, jobId,
    ));
    const outputPath = path.join(workspace, outputRelative);
    const outputStat = await fs.stat(outputPath);
    if (!outputStat.isFile() || outputStat.size === 0) throw new Error('HyperFrames completed without producing a non-empty MP4.');
    res.json({
      jobId,
      type: 'mp4',
      renderUrl: `${req.protocol}://${req.get('host')}/workspaces/${jobId}/${outputRelative.replace(/\\/g, '/')}`,
      bytes: outputStat.size,
      log: `${stdout}${stderr}`.trim(),
    });
  } catch (error) {
    res.status(400).json({error: error instanceof Error ? error.message : 'HyperFrames render failed.'});
  }
});

app.post('/api/jobs/:jobId/snapshots', express.json(), async (req, res) => {
  try {
    const jobId = req.params.jobId;
    const workspace = getJobWorkspace(jobId);
    const previewPath = path.join(workspace, 'index.html');
    const html = await fs.readFile(previewPath, 'utf8');
    const duration = Number(html.match(/data-duration=["']([\d.]+)["']/i)?.[1]);
    const start = Number(req.body?.start);
    const end = Number(req.body?.end);
    const frames = Number(req.body?.frames ?? 8);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new Error('Snapshot range must have a non-negative start and a later end time.');
    }
    if (Number.isFinite(duration) && end > duration) throw new Error(`Snapshot range ends at ${end}s, beyond the ${duration}s composition.`);
    if (!Number.isInteger(frames) || frames < 2 || frames > 24) throw new Error('Choose between 2 and 24 snapshot frames.');
    const snapshotId = randomUUID();
    const outputRelative = path.join('snapshots', snapshotId);
    await fs.mkdir(path.join(workspace, outputRelative), {recursive: true});
    const range = `${start},${end}`;
    const {stdout, stderr} = await withJobOperationLock(jobId, () => runHyperframes(
      ['snapshot', '--range', range, '--frames', String(frames), '--output', outputRelative, '--json'], workspace, jobId,
    ));
    const files = await listPngFiles(workspace, outputRelative);
    if (!files.length) throw new Error(`HyperFrames did not return any PNG snapshots. ${stderr || stdout}`.trim());
    const snapshots = files.map((file, index) => ({
      time: start + ((end - start) * index) / files.length,
      url: `${req.protocol}://${req.get('host')}/workspaces/${jobId}/${file.replace(/\\/g, '/')}`,
    }));
    res.json({jobId, range: {start, end}, frames: snapshots.length, snapshots, log: `${stdout}${stderr}`.trim()});
  } catch (error) {
    res.status(400).json({error: error instanceof Error ? error.message : 'HyperFrames snapshots failed.'});
  }
});

app.use('/workspaces', express.static(workspaceRoot, {fallthrough: false}));
app.use(express.static(path.join(root, 'dist')));

await ensureCompilerRepos();
await fs.mkdir(workspaceRoot, {recursive: true});
const httpServer = app.listen(port, host, () => console.log(`Compiler server listening on http://${host}:${port}`));
export {httpServer};
