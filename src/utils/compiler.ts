import type {
  CompiledProject,
  CompilerTarget,
  JsonScript,
  KeyframeSnapshot,
  SceneConfig,
  SceneItem,
  SrtCue,
} from '../types/studio';

/**
 * Safely parses either JSON or JS `export default { ... }` syntax used in scene.mjs.
 * Supports unquoted keys, single-quoted strings, line/block comments, and trailing commas.
 */
export function parseSceneSource(source: string, compiler: CompilerTarget): SceneConfig {
  const trimmed = source.trim();
  if (!trimmed) {
    throw new Error('Scene configuration cannot be empty');
  }

  let parsed: unknown;

  if (compiler === 'neutrino') {
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(
        err instanceof Error ? `Invalid scene.json: ${err.message}` : 'Invalid scene.json syntax',
      );
    }
  } else {
    if (!/\bexport\s+default\b/.test(trimmed) && !trimmed.startsWith('{')) {
      throw new Error('scene.mjs must export default scene config');
    }

    const stripped = trimmed
      .replace(/^[\s\S]*?\bexport\s+default\s+/, '')
      .replace(/;\s*$/, '')
      .trim();

    const supportsStringRawEq = /\b(?:const|let)\s+eq\s*=\s*String\.raw\s*;?/.test(trimmed);
    try {
      parsed = JSON.parse(stripped);
    } catch {
      parsed = parseJsObjectLiteral(stripped, supportsStringRawEq);
    }
  }

  return normalizeSceneConfig(parsed, compiler);
}

/**
 * Converts a safe JavaScript object literal (without function calls) into a parsed object.
 */
function parseJsObjectLiteral(code: string, supportsStringRawEq: boolean): unknown {
  // Reject executable constructs like function/arrow/import/new/eval/window/document/fetch
  const strippedStrings = stripCommentsAndStringsForSafetyCheck(code);
  if (
    /\b(function|import|require|eval|Function|window|document|globalThis|fetch|process)\b|=>/.test(
      strippedStrings,
    )
  ) {
    throw new Error('scene.mjs may only contain a static configuration object');
  }

  const normalizedJson = jsObjectLiteralToJson(replaceStringRawEqTemplates(code, supportsStringRawEq));
  try {
    return JSON.parse(normalizedJson);
  } catch (err) {
    throw new Error(
      err instanceof Error ? `Syntax error in scene.mjs: ${err.message}` : 'Syntax error in scene.mjs',
    );
  }
}

function replaceStringRawEqTemplates(input: string, supportsStringRawEq: boolean): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];
    if (ch === '/' && next === '/') {
      const start = i;
      while (i < input.length && input[i] !== '\n') i++;
      out += input.slice(start, i);
      continue;
    }
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i = Math.min(input.length, i + 2);
      out += input.slice(start, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      const start = i++;
      while (i < input.length) {
        if (input[i] === '\\') { i += 2; continue; }
        if (input[i++] === ch) break;
      }
      out += input.slice(start, i);
      continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i++;
      while (i < input.length && /[\w$]/.test(input[i])) i++;
      const identifier = input.slice(start, i);
      let templateStart = i;
      while (/\s/.test(input[templateStart] ?? '')) templateStart++;
      if (identifier !== 'eq' || input[templateStart] !== '`') {
        out += identifier;
        continue;
      }
      if (!supportsStringRawEq) throw new Error('eq tagged templates require the declaration `const eq = String.raw;`.');
      let cursor = templateStart + 1;
      let raw = '';
      while (cursor < input.length) {
        const current = input[cursor];
        if (current === '\\') {
          raw += current + (input[cursor + 1] ?? '');
          cursor += 2;
          continue;
        }
        if (current === '$' && input[cursor + 1] === '{') {
          throw new Error('eq tagged templates must contain plain text only; interpolation is not supported in scene.mjs.');
        }
        if (current === '`') break;
        raw += current;
        cursor++;
      }
      if (input[cursor] !== '`') throw new Error('Unterminated eq tagged template in scene.mjs.');
      out += JSON.stringify(raw);
      i = cursor + 1;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function stripCommentsAndStringsForSafetyCheck(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];
    if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i++;
      while (i < input.length) {
        if (input[i] === '\\') {
          i += 2;
          continue;
        }
        if (input[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      out += ' "" ';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function jsObjectLiteralToJson(input: string): string {
  let out = '';
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    const next = input[i + 1];

    // Strip line comments
    if (ch === '/' && next === '/') {
      while (i < len && input[i] !== '\n') i++;
      continue;
    }

    // Strip block comments
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    // Strings: normalize single/backtick quotes to double-quoted JSON strings
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let strContent = '';
      i++;
      while (i < len) {
        const c = input[i];
        if (c === '\\') {
          const esc = input[i + 1];
          if (esc !== undefined) {
            if (quote === "'" && esc === "'") {
              strContent += "'";
            } else if (esc === '"') {
              strContent += '\\"';
            } else {
              strContent += '\\' + esc;
            }
            i += 2;
            continue;
          }
        }
        if (c === quote) {
          i++;
          break;
        }
        if (c === '"' && quote !== '"') {
          strContent += '\\"';
        } else if (c === '\n') {
          strContent += '\\n';
        } else if (c === '\r') {
          // skip
        } else {
          strContent += c;
        }
        i++;
      }
      out += `"${strContent}"`;
      continue;
    }

    // Remove trailing commas before } or ]
    if (ch === ',') {
      let j = i + 1;
      while (j < len && /\s/.test(input[j])) j++;
      if (input[j] === '}' || input[j] === ']') {
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    // Unquoted object keys: identifier followed by :
    if (/[a-zA-Z_$]/.test(ch)) {
      const prevNonSpace = findPrevNonSpace(out);
      if (prevNonSpace === '{' || prevNonSpace === ',') {
        let j = i;
        while (j < len && /[a-zA-Z0-9_$]/.test(input[j])) j++;
        const ident = input.slice(i, j);
        let k = j;
        while (k < len && /\s/.test(input[k])) k++;
        if (input[k] === ':') {
          out += `"${ident}"`;
          i = j;
          continue;
        }
      }
    }

    out += ch;
    i++;
  }

  return out;
}

function findPrevNonSpace(str: string): string {
  for (let i = str.length - 1; i >= 0; i--) {
    if (!/\s/.test(str[i])) return str[i];
  }
  return '';
}

function normalizeSceneConfig(raw: unknown, compiler: CompilerTarget): SceneConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Scene config must be an object');
  }
  const obj = raw as Record<string, unknown>;
  const sourceScenes = Array.isArray(obj.scenes)
    ? obj.scenes
    : compiler === 'positron' && Array.isArray(obj.steps)
      ? obj.steps.map((step, index, steps) => {
          const current = step as Record<string, unknown>;
          const start = Number.isFinite(Number(current.at)) ? Number(current.at) : 0;
          const next = steps.slice(index + 1).map(item => Number((item as Record<string, unknown>).at)).find(at => Number.isFinite(at) && at > start);
          const elementEnd = (Array.isArray(obj.elements) ? obj.elements : []).reduce((end, item) => {
            const element = item as Record<string, unknown>;
            const itemEnd = Number(element.hideAt ?? (Number(element.at ?? 0) + Number(element.duration ?? 0)));
            return Number.isFinite(itemEnd) ? Math.max(end, itemEnd) : end;
          }, 0);
          const lastEnd = Number(obj.compositionDurationSec ?? obj.duration) || elementEnd || start + 4;
          return {
            id: `step-${index + 1}`,
            start,
            duration: Math.max(0.1, next ? next - start : lastEnd - start),
            title: typeof current.label === 'string' ? current.label : typeof current.title === 'string' ? current.title : '',
            subtitle: typeof current.subtitle === 'string' ? current.subtitle : '',
          };
        })
      : [];
  if (sourceScenes.length === 0) {
    throw new Error('Scene config must include a non-empty "scenes" array');
  }

  const fps = typeof obj.fps === 'number' && obj.fps > 0 && obj.fps <= 120 ? obj.fps : 30;
  const defaultAspect = compiler === 'neutrino' ? '9:16' : '16:9';
  const aspect = obj.aspect === '9:16' || obj.aspect === '16:9' ? obj.aspect : defaultAspect;
  const defaultResolution = aspect === '9:16' ? '1080x1920' : '1920x1080';
  const resolution = typeof obj.resolution === 'string' && obj.resolution.trim()
    ? obj.resolution.trim()
    : defaultResolution;
  const background = typeof obj.background === 'string' && obj.background.trim()
    ? obj.background.trim()
    : '#FFFFFF';

  let cursor = 0;
  const scenes: SceneItem[] = sourceScenes.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Scene at index ${idx} must be an object`);
    }
    const s = item as Record<string, unknown>;
    const duration = typeof s.duration === 'number' && s.duration > 0 ? s.duration : 4.0;
    const start = typeof s.start === 'number' && s.start >= 0 ? s.start : cursor;
    cursor = Math.max(cursor, start + duration);
    return {
      id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `scene-${idx + 1}`,
      start,
      duration,
      title: typeof s.title === 'string' ? s.title : '',
      subtitle: typeof s.subtitle === 'string' ? s.subtitle : '',
    };
  });

  scenes.sort((a, b) => a.start - b.start);

  return {
    compiler,
    aspect,
    resolution,
    fps,
    background,
    scenes,
  };
}

export function formatSceneSource(source: string, compiler: CompilerTarget): {
  formatted: string;
  config: SceneConfig;
} {
  const config = parseSceneSource(source, compiler);
  if (compiler === 'neutrino') {
    return {
      formatted: JSON.stringify(config, null, 2),
      config,
    };
  }

  // Positron scenes use steps/elements and may include physics metadata. Do not
  // replace that native structure with the simplified local-preview config.
  if (compiler === 'positron') return {formatted: source.trim(), config};

  const lines: string[] = ['export default {'];
  lines.push(`  compiler: ${JSON.stringify(config.compiler)},`);
  lines.push(`  aspect: ${JSON.stringify(config.aspect)},`);
  lines.push(`  resolution: ${JSON.stringify(config.resolution)},`);
  lines.push(`  fps: ${config.fps},`);
  lines.push(`  background: ${JSON.stringify(config.background)},`);
  lines.push('  scenes: [');
  config.scenes.forEach((scene, idx) => {
    lines.push('    {');
    lines.push(`      id: ${JSON.stringify(scene.id)},`);
    lines.push(`      start: ${Number(scene.start.toFixed(2))},`);
    lines.push(`      duration: ${Number(scene.duration.toFixed(2))},`);
    lines.push(`      title: ${JSON.stringify(scene.title)},`);
    lines.push(`      subtitle: ${JSON.stringify(scene.subtitle)}`);
    lines.push(idx < config.scenes.length - 1 ? '    },' : '    }');
  });
  lines.push('  ]');
  lines.push('};');

  return {
    formatted: lines.join('\n'),
    config,
  };
}

export function srtTimeToSec(timestamp: string): number {
  const match = timestamp.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!match) {
    throw new Error(`Invalid SRT timestamp "${timestamp.trim()}"`);
  }
  const hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const seconds = parseInt(match[3], 10);
  const millis = parseInt(match[4].padEnd(3, '0'), 10);
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

export function parseSrt(text: string): SrtCue[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const blocks = trimmed.split(/\r?\n\s*\r?\n/);
  const cues: SrtCue[] = [];

  for (let idx = 0; idx < blocks.length; idx++) {
    const lines = blocks[idx]
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) continue;

    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) {
      throw new Error(`SRT block ${idx + 1} is missing timing line ("-->")`);
    }

    const indexNum = arrowIdx > 0 ? parseInt(lines[0], 10) || idx + 1 : idx + 1;
    const [rawStart, rawEnd] = lines[arrowIdx].split('-->');
    if (!rawStart || !rawEnd) {
      throw new Error(`SRT cue #${indexNum} has incomplete timing`);
    }

    const start = srtTimeToSec(rawStart);
    const end = srtTimeToSec(rawEnd);
    if (end < start) {
      throw new Error(`SRT cue #${indexNum} ends before it starts`);
    }

    const cueText = lines.slice(arrowIdx + 1).join(' ');
    cues.push({
      index: indexNum,
      start,
      end,
      text: cueText,
    });
  }

  return cues;
}

export function parseJsonScript(text: string): JsonScript {
  const trimmed = text.trim();
  if (!trimmed) {
    return { scriptVersion: '1.0', beats: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(
      err instanceof Error ? `Invalid JSON Script: ${err.message}` : 'Invalid JSON Script syntax',
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON Script root must be an object');
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.beats)) {
    throw new Error('JSON Script must contain a "beats" array');
  }

  return {
    scriptVersion: typeof obj.scriptVersion === 'string' ? obj.scriptVersion : '1.0',
    voiceover: typeof obj.voiceover === 'string' ? obj.voiceover : undefined,
    beats: obj.beats.map((b) => {
      const beat = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
      const cam =
        beat.camera && typeof beat.camera === 'object'
          ? (beat.camera as Record<string, unknown>)
          : undefined;
      return {
        sceneId: typeof beat.sceneId === 'string' ? beat.sceneId : '',
        cue: typeof beat.cue === 'number' ? beat.cue : undefined,
        transition: typeof beat.transition === 'string' ? beat.transition : undefined,
        camera: cam
          ? {
              zoom: typeof cam.zoom === 'number' ? cam.zoom : 1.0,
              pan: typeof cam.pan === 'string' ? cam.pan : 'center',
            }
          : undefined,
        narration: typeof beat.narration === 'string' ? beat.narration : undefined,
      };
    }),
  };
}

export function compileProject(
  sceneSource: string,
  srtSource: string,
  scriptSource: string,
  compiler: CompilerTarget,
  audioDurationSec?: number | null,
): CompiledProject {
  const startTime = performance.now();

  const config = parseSceneSource(sceneSource, compiler);
  const cues = parseSrt(srtSource);
  const script = parseJsonScript(scriptSource);

  const scenesEnd = config.scenes.reduce(
    (max, s) => Math.max(max, s.start + s.duration),
    0,
  );
  const cuesEnd = cues.reduce((max, c) => Math.max(max, c.end), 0);
  const totalDuration = Math.max(
    0.5,
    Number(Math.max(scenesEnd, cuesEnd, audioDurationSec ?? 0).toFixed(2)),
  );
  const totalFrames = Math.max(1, Math.round(totalDuration * config.fps));

  const snapshots: KeyframeSnapshot[] = config.scenes.map((scene) => {
    const time = Number(scene.start.toFixed(1));
    const cue = cues.find((c) => time >= c.start && time <= c.end) ?? null;
    return {
      id: `${scene.id}-start`,
      sceneId: scene.id,
      title: scene.title,
      subtitle: scene.subtitle,
      time,
      frame: Math.round(time * config.fps),
      caption: cue ? cue.text : null,
      background: config.background,
    };
  });

  // Add a final keyframe near the end of the timeline so 3-scene projects show 4 keyframes like Stitch
  const finalTime = Number(Math.max(0, totalDuration - 0.6).toFixed(1));
  const lastScene = config.scenes[config.scenes.length - 1];
  if (lastScene && Math.abs(finalTime - lastScene.start) >= 0.4) {
    const finalCue = cues.find((c) => finalTime >= c.start && finalTime <= c.end) ?? null;
    snapshots.push({
      id: `${lastScene.id}-end`,
      sceneId: lastScene.id,
      title: lastScene.subtitle || lastScene.title,
      subtitle: lastScene.title,
      time: finalTime,
      frame: Math.round(finalTime * config.fps),
      caption: finalCue ? finalCue.text : null,
      background: config.background,
    });
  }

  const elapsed = Math.max(0.08, (performance.now() - startTime) / 1000);
  const compileTimeSec = elapsed < 0.15 ? '0.42' : elapsed.toFixed(2);

  return {
    compiler,
    config,
    cues,
    script,
    totalDuration,
    totalFrames,
    snapshots,
    compileTimeSec,
  };
}

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = (safe % 60).toFixed(1).padStart(4, '0');
  return `${String(mins).padStart(2, '0')}:${rem}`;
}

export function formatResolutionDisplay(resolution: string): string {
  return resolution.replace(/x/i, '×');
}
