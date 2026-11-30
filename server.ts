import crypto from 'crypto';
import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import { fileURLToPath } from 'url';
import { analyzeProjectDirectory } from './server/analyzer.js';
import {
  generateAllConfigPreviews,
  generateElectronBuilderYml,
  generateElectronMainCjs,
  generateNsisScript,
  generatePreloadCjs,
  generateWindowsBatchScript,
  sanitizeExecutableName,
  sanitizePathSegment,
} from './server/generator.js';
import { generateWindowsIcon, wrapPngBufferAsIco } from './server/ico.js';
import { validateDesktopConfig } from './src/lib/validation.js';
import { createBuildHistoryEntry } from './src/lib/buildTimeEstimator.js';
import type {
  BuildArtifactInfo,
  BuildHistoryEntry,
  BuildJobStatus,
  DesktopConfig,
  PackageInstallJobStatus,
  ProjectSourceType,
} from './src/types/packager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = __dirname;
const JOBS_BASE_DIR = path.join(os.tmpdir(), 'winforge-packager');
fs.mkdirSync(JOBS_BASE_DIR, { recursive: true });

// Ensure workspace build/icon.ico exists on startup
const defaultBuildDir = path.join(WORKSPACE_ROOT, 'build');
const defaultIconPath = path.join(defaultBuildDir, 'icon.ico');
const defaultPreviewPath = path.join(defaultBuildDir, 'icon-preview.png');
if (!fs.existsSync(defaultIconPath)) {
  fs.mkdirSync(defaultBuildDir, { recursive: true });
  const generated = generateWindowsIcon({
    letter: 'M',
    backgroundHex: '#0F172A',
    accentHex: '#2563EB',
    shape: 'rounded',
  });
  fs.writeFileSync(defaultIconPath, generated.icoBuffer);
  fs.writeFileSync(defaultPreviewPath, generated.previewPngBuffer);
}

interface ImportedProjectRecord {
  root: string;
  sourceType: Exclude<ProjectSourceType, 'workspace'>;
  sourceLocation?: string;
}

const importedProjects = new Map<string, ImportedProjectRecord>();
const buildJobs = new Map<string, BuildJobStatus>();
const buildEmitters = new Map<string, EventEmitter>();
const installJobs = new Map<string, PackageInstallJobStatus>();
const installEmitters = new Map<string, EventEmitter>();
let latestBuildId: string | null = null;

const BUILD_HISTORY_FILE = path.join(JOBS_BASE_DIR, 'build-history.json');

function loadServerBuildHistory(): BuildHistoryEntry[] {
  try {
    if (!fs.existsSync(BUILD_HISTORY_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(BUILD_HISTORY_FILE, 'utf-8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is BuildHistoryEntry =>
        Boolean(item) &&
        typeof item.buildId === 'string' &&
        typeof item.totalDurationMs === 'number' &&
        item.totalDurationMs > 0 &&
        typeof item.stepDurationsMs === 'object' &&
        item.stepDurationsMs !== null
    );
  } catch {
    return [];
  }
}

function appendServerBuildHistory(entry: BuildHistoryEntry): void {
  try {
    const existing = loadServerBuildHistory().filter((item) => item.buildId !== entry.buildId);
    existing.push(entry);
    fs.writeFileSync(BUILD_HISTORY_FILE, JSON.stringify(existing.slice(-40), null, 2), 'utf-8');
  } catch {
    // Non-fatal history persistence error
  }
}

const VALID_NPM_PACKAGE_REGEX = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'www.github.com',
  'api.github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
]);
const GITHUB_SEGMENT_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const GITHUB_BRANCH_REGEX = /^[A-Za-z0-9._/-]{1,128}$/;
const MAX_IMPORT_BYTES = 100 * 1024 * 1024; // 100MB

function resolveProjectRoot(projectId?: string): {
  root: string;
  sourceType: ProjectSourceType;
  id: string;
  sourceLocation?: string;
} {
  if (projectId && projectId !== 'workspace' && importedProjects.has(projectId)) {
    const rec = importedProjects.get(projectId)!;
    return {
      root: rec.root,
      sourceType: rec.sourceType,
      id: projectId,
      sourceLocation: rec.sourceLocation,
    };
  }
  return { root: WORKSPACE_ROOT, sourceType: 'workspace', id: 'workspace' };
}

function parseGitHubRepoUrl(
  rawUrl: string,
  branchOverride?: string
): { owner: string; repo: string; branch?: string; canonicalUrl: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a GitHub repository URL (for example: https://github.com/owner/repo).');
  }

  let normalizedUrl = trimmed;
  if (/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?:\.git)?$/.test(trimmed)) {
    normalizedUrl = `https://github.com/${trimmed}`;
  } else if (/^(?:www\.)?github\.com\//i.test(trimmed)) {
    normalizedUrl = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    throw new Error('Invalid URL format. Enter a valid https://github.com/owner/repo link.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS GitHub repository URLs are allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new Error('Only github.com repository URLs are supported.');
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new Error('GitHub URL must include both owner and repository name (github.com/owner/repo).');
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');

  if (
    !GITHUB_SEGMENT_REGEX.test(owner) ||
    !GITHUB_SEGMENT_REGEX.test(repo) ||
    owner.includes('..') ||
    repo.includes('..')
  ) {
    throw new Error('Invalid GitHub owner or repository name.');
  }

  let branch: string | undefined;
  if (typeof branchOverride === 'string' && branchOverride.trim()) {
    branch = branchOverride.trim();
  } else if (segments[2] === 'tree' && segments.length >= 4) {
    branch = decodeURIComponent(segments.slice(3).join('/'));
  }

  if (branch) {
    if (
      !GITHUB_BRANCH_REGEX.test(branch) ||
      branch.includes('..') ||
      branch.startsWith('-') ||
      branch.startsWith('/') ||
      branch.endsWith('/')
    ) {
      throw new Error('Invalid GitHub branch name.');
    }
  }

  return {
    owner,
    repo,
    branch,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

async function fetchAllowedGitHubResponse(urlStr: string, maxRedirects = 3): Promise<globalThis.Response> {
  let currentUrl = urlStr;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== 'https:' || !ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error('Blocked outbound request to a non-GitHub host.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'WinForge-Desktop-Packager/1.0',
          Accept: 'application/vnd.github+json, application/zip, */*',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('GitHub returned a redirect without a destination.');
        }
        currentUrl = new URL(location, parsed).toString();
        continue;
      }

      return response;
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error('Too many redirects while downloading repository from GitHub.');
}

async function readResponseBufferWithLimit(response: globalThis.Response, maxBytes: number): Promise<Buffer> {
  const contentLength = Number(response.headers.get('content-length') || '0');
  if (contentLength > maxBytes) {
    throw new Error('Repository archive exceeds the 100 MB import limit.');
  }

  if (!response.body) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error('Repository archive exceeds the 100 MB import limit.');
    }
    return Buffer.from(ab);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Repository archive exceeds the 100 MB import limit.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

function extractZipSafely(zipBuffer: Buffer, extractDir: string): string {
  const resolvedBase = path.resolve(extractDir);
  const baseWithSep = resolvedBase + path.sep;
  fs.mkdirSync(resolvedBase, { recursive: true });

  const zip = new AdmZip(zipBuffer);
  const entries = zip.getEntries();

  for (const entry of entries) {
    const entryName = entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!entryName || entryName.includes('\0') || entryName.includes('..') || path.isAbsolute(entryName)) {
      continue; // Prevent Zip Slip path traversal
    }
    if (
      entryName.includes('node_modules/') ||
      entryName.startsWith('__MACOSX/') ||
      entryName.includes('/.git/') ||
      entryName.startsWith('.git/')
    ) {
      continue;
    }
    const targetPath = path.resolve(resolvedBase, entryName);
    if (targetPath !== resolvedBase && !targetPath.startsWith(baseWithSep)) {
      continue;
    }
    if (entry.isDirectory) {
      fs.mkdirSync(targetPath, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, entry.getData());
    }
  }

  // If archive wrapped everything inside a single top-level folder, unwrap to that root
  let effectiveRoot = resolvedBase;
  const topLevel = fs.readdirSync(resolvedBase, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'));
  if (topLevel.length === 1 && topLevel[0].isDirectory()) {
    effectiveRoot = path.join(resolvedBase, topLevel[0].name);
  }
  return effectiveRoot;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(1024 * 256);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function hasValidPeHeader(filePath: string): boolean {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(2);
  try {
    fs.readSync(fd, buf, 0, 2, 0);
    return buf[0] === 0x4d && buf[1] === 0x5a; // "MZ"
  } finally {
    fs.closeSync(fd);
  }
}

function collectReleaseArtifacts(rootDir: string, projectId: string): BuildArtifactInfo[] {
  const releaseDir = path.join(rootDir, 'release');
  if (!fs.existsSync(releaseDir)) return [];

  const artifacts: BuildArtifactInfo[] = [];
  const topEntries = fs.readdirSync(releaseDir, { withFileTypes: true });

  for (const entry of topEntries) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.exe')) {
      const fullPath = path.join(releaseDir, entry.name);
      const stat = fs.statSync(fullPath);
      artifacts.push({
        name: entry.name,
        relativePath: `release/${entry.name}`,
        kind: 'installer',
        sizeBytes: stat.size,
        sha256: sha256File(fullPath),
        modifiedAt: stat.mtime.toISOString(),
        validPeHeader: hasValidPeHeader(fullPath),
        downloadUrl: `/api/artifacts/download/installer?projectId=${encodeURIComponent(projectId)}`,
      });
    }
  }

  const unpackedFolderName = ['win-unpacked', 'win-arm64-unpacked'].find((dirName) =>
    fs.existsSync(path.join(releaseDir, dirName))
  );
  const unpackedDir = unpackedFolderName ? path.join(releaseDir, unpackedFolderName) : null;
  if (unpackedDir && unpackedFolderName) {
    const unpackedEntries = fs.readdirSync(unpackedDir, { withFileTypes: true });
    for (const entry of unpackedEntries) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.exe')) {
        const fullPath = path.join(unpackedDir, entry.name);
        const stat = fs.statSync(fullPath);
        artifacts.push({
          name: entry.name,
          relativePath: `release/${unpackedFolderName}/${entry.name}`,
          kind: 'executable',
          sizeBytes: stat.size,
          sha256: sha256File(fullPath),
          modifiedAt: stat.mtime.toISOString(),
          validPeHeader: hasValidPeHeader(fullPath),
          downloadUrl: `/api/artifacts/download/unpacked?projectId=${encodeURIComponent(projectId)}`,
        });
      }
    }

    const asarPath = path.join(unpackedDir, 'resources', 'app.asar');
    if (fs.existsSync(asarPath)) {
      const stat = fs.statSync(asarPath);
      artifacts.push({
        name: 'app.asar',
        relativePath: `release/${unpackedFolderName}/resources/app.asar`,
        kind: 'asar',
        sizeBytes: stat.size,
        sha256: sha256File(asarPath),
        modifiedAt: stat.mtime.toISOString(),
        validPeHeader: null,
        downloadUrl: `/api/artifacts/download/unpacked?projectId=${encodeURIComponent(projectId)}`,
      });
    }
  }

  return artifacts;
}

function runCommandStreaming(
  command: string,
  args: string[],
  cwd: string,
  onLog: (line: string) => void
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: {
        ...process.env,
        FORCE_COLOR: '0',
        CSC_IDENTITY_AUTO_DISCOVERY: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdoutRemainder = '';
    let stderrRemainder = '';

    child.stdout.on('data', (chunk: Buffer) => {
      const lines = (stdoutRemainder + chunk.toString('utf-8')).split(/\r?\n/);
      stdoutRemainder = lines.pop() || '';
      for (const line of lines) {
        if (line.trim()) onLog(line);
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const lines = (stderrRemainder + chunk.toString('utf-8')).split(/\r?\n/);
      stderrRemainder = lines.pop() || '';
      for (const line of lines) {
        if (line.trim()) onLog(line);
      }
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (stdoutRemainder.trim()) onLog(stdoutRemainder);
      if (stderrRemainder.trim()) onLog(stderrRemainder);
      resolve(code ?? 1);
    });
  });
}

function copyDirectoryRecursive(src: string, dest: string, skipDirs = new Set(['node_modules', 'release', '.git'])) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    if (skipDirs.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath, skipDirs);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '10mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMPORT_BYTES, files: 2000 }, // 100MB max archive / 2000 folder files
  });

  // 1. Analyze project directory (workspace, uploaded ZIP, local folder, or GitHub repo)
  app.get('/api/project/analyze', (req, res) => {
    try {
      res.setHeader('Accept-CH', 'Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Platform');
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : 'workspace';
      const clientArch = typeof req.query.clientArch === 'string' ? req.query.clientArch : undefined;
      const resolved = resolveProjectRoot(projectId);
      const analysis = analyzeProjectDirectory(
        resolved.root,
        resolved.id,
        resolved.sourceType,
        {
          clientArch,
          archHeader: typeof req.headers['sec-ch-ua-arch'] === 'string' ? req.headers['sec-ch-ua-arch'] : undefined,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        },
        resolved.sourceLocation
      );
      res.json(analysis);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to analyze project directory.' });
    }
  });

  // 2. Upload an existing web application ZIP archive and inspect it
  app.post('/api/project/upload', upload.single('archive'), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Please upload a .zip archive containing your web application.' });
      }
      const projectId = `proj_${crypto.randomBytes(6).toString('hex')}`;
      const extractDir = path.join(JOBS_BASE_DIR, projectId, 'source');
      const effectiveRoot = extractZipSafely(req.file.buffer, extractDir);
      const sourceLocation = req.file.originalname || 'Uploaded ZIP archive';

      importedProjects.set(projectId, {
        root: effectiveRoot,
        sourceType: 'uploaded',
        sourceLocation,
      });
      const clientArch = typeof req.body?.clientArch === 'string' ? req.body.clientArch : undefined;
      const analysis = analyzeProjectDirectory(
        effectiveRoot,
        projectId,
        'uploaded',
        {
          clientArch,
          archHeader: typeof req.headers['sec-ch-ua-arch'] === 'string' ? req.headers['sec-ch-ua-arch'] : undefined,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        },
        sourceLocation
      );
      res.json(analysis);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to extract uploaded ZIP archive.' });
    }
  });

  // 2b. Import a local project folder selected from the user's drive
  app.post('/api/project/upload-folder', upload.array('files', 2000), (req, res) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'Selected folder does not contain any supported source files.' });
      }

      let relativePaths: string[] = [];
      if (typeof req.body?.relativePaths === 'string') {
        try {
          const parsed = JSON.parse(req.body.relativePaths);
          if (Array.isArray(parsed)) {
            relativePaths = parsed.map((p) => (typeof p === 'string' ? p : ''));
          }
        } catch {
          return res.status(400).json({ error: 'Invalid folder file path metadata.' });
        }
      }

      const projectId = `fld_${crypto.randomBytes(6).toString('hex')}`;
      const extractDir = path.resolve(JOBS_BASE_DIR, projectId, 'source');
      const baseWithSep = extractDir + path.sep;
      fs.mkdirSync(extractDir, { recursive: true });

      let totalBytes = 0;
      let writtenCount = 0;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        totalBytes += file.size;
        if (totalBytes > MAX_IMPORT_BYTES) {
          fs.rmSync(path.join(JOBS_BASE_DIR, projectId), { recursive: true, force: true });
          return res.status(400).json({ error: 'Selected project folder exceeds the 100 MB import limit.' });
        }

        const rawRel = (relativePaths[i] || file.originalname || '').replace(/\\/g, '/').replace(/^\/+/, '');
        if (!rawRel || rawRel.includes('\0') || /^[A-Za-z]:/.test(rawRel)) {
          continue;
        }
        const segments = rawRel.split('/').filter(Boolean);
        if (segments.length === 0 || segments.some((seg) => seg === '..' || seg === '.')) {
          continue;
        }
        if (
          segments.includes('node_modules') ||
          segments.includes('.git') ||
          segments.includes('release') ||
          segments.includes('__MACOSX')
        ) {
          continue;
        }

        const targetPath = path.resolve(extractDir, ...segments);
        if (!targetPath.startsWith(baseWithSep)) {
          continue;
        }

        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, file.buffer);
        writtenCount++;
      }

      if (writtenCount === 0) {
        fs.rmSync(path.join(JOBS_BASE_DIR, projectId), { recursive: true, force: true });
        return res.status(400).json({ error: 'No valid project files were found in the selected local folder.' });
      }

      let effectiveRoot = extractDir;
      const topLevel = fs.readdirSync(extractDir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'));
      let folderLabel = typeof req.body?.folderName === 'string' && req.body.folderName.trim() ? req.body.folderName.trim() : 'Local Folder';
      if (topLevel.length === 1 && topLevel[0].isDirectory()) {
        effectiveRoot = path.join(extractDir, topLevel[0].name);
        folderLabel = topLevel[0].name;
      }

      const sourceLocation = `Local folder: ${folderLabel}`;
      importedProjects.set(projectId, {
        root: effectiveRoot,
        sourceType: 'folder',
        sourceLocation,
      });

      const clientArch = typeof req.body?.clientArch === 'string' ? req.body.clientArch : undefined;
      const analysis = analyzeProjectDirectory(
        effectiveRoot,
        projectId,
        'folder',
        {
          clientArch,
          archHeader: typeof req.headers['sec-ch-ua-arch'] === 'string' ? req.headers['sec-ch-ua-arch'] : undefined,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        },
        sourceLocation
      );
      res.json(analysis);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to import selected local project folder.' });
    }
  });

  // 2c. Import a public web application directly from a GitHub repository URL
  app.post('/api/project/import-github', async (req, res) => {
    try {
      const { repoUrl, branch: requestedBranch, clientArch } = (req.body || {}) as {
        repoUrl?: string;
        branch?: string;
        clientArch?: string;
      };

      const parsedRepo = parseGitHubRepoUrl(repoUrl || '', requestedBranch);
      const branchesToTry: string[] = [];

      if (parsedRepo.branch) {
        branchesToTry.push(parsedRepo.branch);
      } else {
        // Attempt GitHub metadata lookup for the repository's default branch, falling back cleanly to main/master
        try {
          const metaRes = await fetchAllowedGitHubResponse(
            `https://api.github.com/repos/${parsedRepo.owner}/${parsedRepo.repo}`
          );
          if (metaRes.ok) {
            const metaJson: any = await metaRes.json();
            if (typeof metaJson?.default_branch === 'string' && GITHUB_BRANCH_REGEX.test(metaJson.default_branch)) {
              branchesToTry.push(metaJson.default_branch);
            }
          } else if (metaRes.status === 404) {
            return res.status(404).json({
              error: `Repository "${parsedRepo.owner}/${parsedRepo.repo}" was not found or is private on GitHub.`,
            });
          }
        } catch {
          // Proceed with standard default branch candidates
        }
        if (!branchesToTry.includes('main')) branchesToTry.push('main');
        if (!branchesToTry.includes('master')) branchesToTry.push('master');
      }

      let zipBuffer: Buffer | null = null;
      let resolvedBranch = branchesToTry[0] || 'main';

      for (const candidateBranch of branchesToTry) {
        const encodedBranch = candidateBranch.split('/').map(encodeURIComponent).join('/');
        const headUrl = `https://codeload.github.com/${parsedRepo.owner}/${parsedRepo.repo}/zip/refs/heads/${encodedBranch}`;
        const response = await fetchAllowedGitHubResponse(headUrl);
        if (response.ok) {
          zipBuffer = await readResponseBufferWithLimit(response, MAX_IMPORT_BYTES);
          resolvedBranch = candidateBranch;
          break;
        }
        if (parsedRepo.branch) {
          // Also allow tag names when user explicitly entered a ref
          const tagUrl = `https://codeload.github.com/${parsedRepo.owner}/${parsedRepo.repo}/zip/refs/tags/${encodedBranch}`;
          const tagRes = await fetchAllowedGitHubResponse(tagUrl);
          if (tagRes.ok) {
            zipBuffer = await readResponseBufferWithLimit(tagRes, MAX_IMPORT_BYTES);
            resolvedBranch = candidateBranch;
            break;
          }
        }
      }

      if (!zipBuffer) {
        return res.status(404).json({
          error: parsedRepo.branch
            ? `Could not download branch or tag "${parsedRepo.branch}" from ${parsedRepo.owner}/${parsedRepo.repo}. Verify the repository is public and the branch name is correct.`
            : `Could not download archive from ${parsedRepo.owner}/${parsedRepo.repo}. Ensure the GitHub repository is public.`,
        });
      }

      const projectId = `gh_${crypto.randomBytes(6).toString('hex')}`;
      const extractDir = path.join(JOBS_BASE_DIR, projectId, 'source');
      const effectiveRoot = extractZipSafely(zipBuffer, extractDir);
      const sourceLocation = `${parsedRepo.canonicalUrl} (${resolvedBranch})`;

      importedProjects.set(projectId, {
        root: effectiveRoot,
        sourceType: 'github',
        sourceLocation,
      });

      const analysis = analyzeProjectDirectory(
        effectiveRoot,
        projectId,
        'github',
        {
          clientArch: typeof clientArch === 'string' ? clientArch : undefined,
          archHeader: typeof req.headers['sec-ch-ua-arch'] === 'string' ? req.headers['sec-ch-ua-arch'] : undefined,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        },
        sourceLocation
      );

      res.json(analysis);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to import project from GitHub URL.' });
    }
  });

  // 3. Generate multi-resolution Windows .ico file
  app.post('/api/icon/generate', (req, res) => {
    try {
      const { projectId, letter, backgroundHex, accentHex, shape } = req.body || {};
      const resolved = resolveProjectRoot(projectId);
      const buildDir = path.join(resolved.root, 'build');
      fs.mkdirSync(buildDir, { recursive: true });

      const generated = generateWindowsIcon({
        letter: typeof letter === 'string' ? letter : 'M',
        backgroundHex: typeof backgroundHex === 'string' ? backgroundHex : '#0F172A',
        accentHex: typeof accentHex === 'string' ? accentHex : '#2563EB',
        shape: shape === 'square' ? 'square' : 'rounded',
      });

      const icoPath = path.join(buildDir, 'icon.ico');
      const pngPath = path.join(buildDir, 'icon-preview.png');
      fs.writeFileSync(icoPath, generated.icoBuffer);
      fs.writeFileSync(pngPath, generated.previewPngBuffer);

      res.json({
        success: true,
        path: 'build/icon.ico',
        sizeBytes: generated.icoBuffer.length,
        resolutions: generated.sizes,
        previewDataUrl: `data:image/png;base64,${generated.previewPngBuffer.toString('base64')}`,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to generate Windows icon.' });
    }
  });

  // 4. Upload custom PNG icon and convert to Windows .ico
  app.post('/api/icon/upload', upload.single('icon'), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No PNG file provided.' });
      }
      const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : 'workspace';
      const resolved = resolveProjectRoot(projectId);
      const buildDir = path.join(resolved.root, 'build');
      fs.mkdirSync(buildDir, { recursive: true });

      const icoBuffer = wrapPngBufferAsIco(req.file.buffer);
      fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
      fs.writeFileSync(path.join(buildDir, 'icon-preview.png'), req.file.buffer);

      res.json({
        success: true,
        path: 'build/icon.ico',
        sizeBytes: icoBuffer.length,
        previewDataUrl: `data:image/png;base64,${req.file.buffer.toString('base64')}`,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to convert PNG to .ico.' });
    }
  });

  // 5. Serve current icon preview PNG
  app.get('/api/icon/preview', (req, res) => {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : 'workspace';
    const resolved = resolveProjectRoot(projectId);
    const pngPath = path.join(resolved.root, 'build', 'icon-preview.png');
    if (fs.existsSync(pngPath)) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(pngPath);
    }
    res.setHeader('Content-Type', 'image/png');
    res.sendFile(defaultPreviewPath);
  });

  // 6. Preview generated Electron + NSIS config files
  app.post('/api/config/preview', (req, res) => {
    try {
      const config = req.body as DesktopConfig;
      const files = generateAllConfigPreviews(config);
      res.json({ files });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to generate config previews.' });
    }
  });

  // 6b. Upload custom license.txt file for NSIS license page
  app.post('/api/license/upload', upload.single('license'), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Please select a plain text (.txt) license file.' });
      }
      const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : 'workspace';
      const resolved = resolveProjectRoot(projectId);
      const buildDir = path.join(resolved.root, 'build');
      fs.mkdirSync(buildDir, { recursive: true });

      const originalName = req.file.originalname || 'license.txt';
      const safeName = sanitizePathSegment(
        originalName.toLowerCase().endsWith('.txt') ? originalName : `${originalName}.txt`,
        'license.txt'
      );
      const content = req.file.buffer.toString('utf-8');
      fs.writeFileSync(path.join(buildDir, safeName), content, 'utf-8');

      res.json({
        success: true,
        filename: safeName,
        path: `build/${safeName}`,
        sizeBytes: Buffer.byteLength(content, 'utf-8'),
        content,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to upload license file.' });
    }
  });

  // 7. Start a REAL Windows Desktop (.EXE) build job
  app.post('/api/build/start', (req, res) => {
    const { projectId, config } = req.body as { projectId?: string; config?: DesktopConfig };
    if (!config || typeof config !== 'object') {
      return res.status(400).json({ error: 'Desktop configuration payload is required.' });
    }
    const validation = validateDesktopConfig(config);
    if (!validation.isValid) {
      return res.status(400).json({
        error: validation.summary || 'Desktop configuration contains invalid fields.',
        fieldErrors: validation.errors,
      });
    }

    const resolved = resolveProjectRoot(projectId);
    const buildId = `bld_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const requestedArch = config?.architecture === 'arm64' ? 'arm64' : 'x64';
    const job: BuildJobStatus = {
      buildId,
      projectId: resolved.id,
      status: 'running',
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: null,
      error: null,
      steps: [
        { id: 'configure', label: 'Write Electron main, preload, icon, and NSIS configuration', status: 'pending' },
        { id: 'web-build', label: 'Compile production web application bundle', status: 'pending' },
        { id: 'electron-package', label: `Package Windows ${requestedArch} Electron app & NSIS Setup.exe`, status: 'pending' },
        { id: 'verify', label: 'Verify PE executable headers, app.asar, and SHA-256 checksums', status: 'pending' },
      ],
      logs: [],
      artifacts: [],
    };

    const emitter = new EventEmitter();
    emitter.setMaxListeners(50);
    buildJobs.set(buildId, job);
    buildEmitters.set(buildId, emitter);
    latestBuildId = buildId;

    const startTime = Date.now();
    const pushLog = (line: string) => {
      job.logs.push(line);
      if (job.logs.length > 1000) {
        job.logs.splice(0, job.logs.length - 1000);
      }
      emitter.emit('log', { line, timestamp: new Date().toISOString() });
    };

    const stepStartTimes = new Map<string, number>();

    const setStep = (id: string, status: BuildJobStatus['steps'][number]['status'], detail?: string) => {
      const step = job.steps.find((s) => s.id === id);
      if (step) {
        const now = Date.now();
        if (status === 'running' && !stepStartTimes.has(id)) {
          stepStartTimes.set(id, now);
          step.startedAt = new Date(now).toISOString();
        } else if (status === 'completed' || status === 'failed') {
          const startedAtMs = stepStartTimes.get(id) ?? startTime;
          step.completedAt = new Date(now).toISOString();
          step.durationMs = Math.max(100, now - startedAtMs);
        }
        step.status = status;
        if (detail !== undefined) step.detail = detail;
        emitter.emit('step', { steps: job.steps });
      }
    };

    // Execute real build pipeline asynchronously
    (async () => {
      try {
        // Step 1: Write Electron & NSIS config files cleanly without breaking original app
        setStep('configure', 'running');
        pushLog(
          `[1/4] Preparing Electron desktop configuration in ${
            resolved.sourceType === 'workspace'
              ? 'workspace root'
              : resolved.sourceLocation || 'imported project directory'
          }...`
        );

        const analysis = analyzeProjectDirectory(
          resolved.root,
          resolved.id,
          resolved.sourceType,
          undefined,
          resolved.sourceLocation
        );
        const effectiveConfig: DesktopConfig = {
          ...config,
          productName: config.productName.trim(),
          appName: (config.appName || config.productName).trim(),
          version: config.version.trim(),
          outputDir: (config.outputDir || analysis.outputDir || 'dist').trim(),
        };

        const electronDir = path.join(resolved.root, 'electron');
        const buildDir = path.join(resolved.root, 'build');
        fs.mkdirSync(electronDir, { recursive: true });
        fs.mkdirSync(buildDir, { recursive: true });

        let licenseAbsPath: string | undefined;
        if (effectiveConfig.includeLicense) {
          const safeLicenseName = sanitizePathSegment(effectiveConfig.licenseFileName || 'license.txt', 'license.txt');
          licenseAbsPath = path.join(buildDir, safeLicenseName);
          fs.writeFileSync(licenseAbsPath, effectiveConfig.licenseContent || 'End-User License Agreement', 'utf-8');
          pushLog(`Wrote NSIS license agreement file: build/${safeLicenseName}`);
        }

        fs.writeFileSync(path.join(electronDir, 'main.cjs'), generateElectronMainCjs(effectiveConfig), 'utf-8');
        fs.writeFileSync(path.join(electronDir, 'preload.cjs'), generatePreloadCjs(), 'utf-8');
        fs.writeFileSync(
          path.join(resolved.root, 'electron-builder.yml'),
          generateElectronBuilderYml(effectiveConfig, process.platform === 'linux'),
          'utf-8'
        );
        fs.writeFileSync(path.join(buildDir, 'installer.nsi'), generateNsisScript(effectiveConfig, licenseAbsPath), 'utf-8');
        fs.writeFileSync(
          path.join(resolved.root, 'build-windows.bat'),
          generateWindowsBatchScript(effectiveConfig),
          'utf-8'
        );

        // Ensure build/icon.ico exists
        const iconPath = path.join(buildDir, 'icon.ico');
        if (!fs.existsSync(iconPath) || !effectiveConfig.customIconUploaded) {
          const generated = generateWindowsIcon({
            letter: effectiveConfig.iconLetter || effectiveConfig.productName.slice(0, 1) || 'M',
            backgroundHex: effectiveConfig.iconBackgroundHex || '#0F172A',
            accentHex: effectiveConfig.iconAccentHex || '#2563EB',
            shape: effectiveConfig.iconShape || 'rounded',
          });
          fs.writeFileSync(iconPath, generated.icoBuffer);
          fs.writeFileSync(path.join(buildDir, 'icon-preview.png'), generated.previewPngBuffer);
        }

        // For imported projects (local folder, GitHub, or ZIP), synthesize or update package.json for Electron
        const pkgPath = path.join(resolved.root, 'package.json');
        if (resolved.sourceType !== 'workspace') {
          let pkg: Record<string, any> = {};
          if (fs.existsSync(pkgPath)) {
            pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
          }
          pkg.name =
            (effectiveConfig.appName || 'my-app')
              .toLowerCase()
              .replace(/[^a-z0-9-]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'my-app';
          pkg.version = effectiveConfig.version || pkg.version || '1.0.0';
          pkg.description = effectiveConfig.description || pkg.description || 'Windows desktop application';
          pkg.author = effectiveConfig.author || pkg.author || 'Desktop App Author';
          pkg.main = 'electron/main.cjs';
          // Ensure electron is not listed in dependencies
          if (pkg.dependencies?.electron) delete pkg.dependencies.electron;
          if (pkg.dependencies?.['electron-builder']) delete pkg.dependencies['electron-builder'];
          pkg.devDependencies = {
            ...(pkg.devDependencies || {}),
            electron: '45.5.0',
          };
          fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), 'utf-8');
        } else {
          // Update metadata fields in workspace package.json safely without breaking scripts/deps
          const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
          pkg.version = effectiveConfig.version || pkg.version || '1.0.0';
          pkg.description = effectiveConfig.description || pkg.description;
          pkg.author = effectiveConfig.author || pkg.author;
          pkg.main = 'electron/main.cjs';
          fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), 'utf-8');
        }

        pushLog('Wrote electron/main.cjs, electron/preload.cjs, electron-builder.yml, build/icon.ico');
        setStep('configure', 'completed', 'All Electron & NSIS config files written');

        // Step 2: Build production web application
        setStep('web-build', 'running');
        if (resolved.sourceType === 'workspace') {
          pushLog('[2/4] Running production Vite build (npm run build)...');
          const code = await runCommandStreaming('npm', ['run', 'build'], WORKSPACE_ROOT, pushLog);
          if (code !== 0) {
            throw new Error(`Production web build exited with code ${code}`);
          }
          setStep('web-build', 'completed', 'dist/ production bundle compiled');
        } else if (analysis.hasBuildScript && analysis.outputDir !== '.') {
          pushLog('[2/4] Installing uploaded project dependencies and running build script...');
          const hasExistingDist = fs.existsSync(path.join(resolved.root, analysis.outputDir, 'index.html'));
          if (hasExistingDist) {
            pushLog(`Found pre-built ${analysis.outputDir}/index.html — preserving compiled bundle.`);
            setStep('web-build', 'completed', `Using pre-built ${analysis.outputDir}/ bundle`);
          } else {
            const installCode = await runCommandStreaming('npm', ['install', '--no-audit', '--no-fund'], resolved.root, pushLog);
            if (installCode !== 0) {
              throw new Error(`npm install failed for uploaded project (code ${installCode})`);
            }
            const buildCode = await runCommandStreaming('npm', ['run', 'build'], resolved.root, pushLog);
            if (buildCode !== 0) {
              throw new Error(`npm run build failed for uploaded project (code ${buildCode})`);
            }
            setStep('web-build', 'completed', `${analysis.outputDir}/ compiled`);
          }
        } else {
          pushLog('[2/4] Static HTML/CSS/JS project detected — packaging source files directly without transpilation.');
          setStep('web-build', 'completed', 'Static web assets verified');
        }

        // Step 3: Run Electron Builder for Windows 64-bit NSIS (.exe)
        setStep('electron-package', 'running');
        const releaseDir = path.join(resolved.root, 'release');
        if (fs.existsSync(releaseDir)) {
          fs.rmSync(releaseDir, { recursive: true, force: true });
        }

        const builderBin = path.join(WORKSPACE_ROOT, 'node_modules', '.bin', 'electron-builder');
        const electronPkgJson = JSON.parse(
          fs.readFileSync(path.join(WORKSPACE_ROOT, 'node_modules', 'electron', 'package.json'), 'utf-8')
        );
        const electronVersion = electronPkgJson.version;

        const targetArch = effectiveConfig.architecture === 'arm64' ? 'arm64' : 'x64';
        pushLog(`[3/4] Running electron-builder --win nsis --${targetArch} (Electron v${electronVersion})...`);
        const builderArgs = [
          '--win',
          'nsis',
          `--${targetArch}`,
          '--config',
          path.join(resolved.root, 'electron-builder.yml'),
          `-c.electronVersion=${electronVersion}`,
        ];
        if (resolved.sourceType !== 'workspace') {
          builderArgs.push('--projectDir', resolved.root);
        }

        const ebCode = await runCommandStreaming(builderBin, builderArgs, resolved.root, pushLog);
        if (ebCode !== 0) {
          throw new Error(`electron-builder exited with code ${ebCode}`);
        }
        setStep('electron-package', 'completed', `NSIS (${targetArch}) installer & unpacked bundle built`);

        // Step 4: Verify generated .exe binaries & checksums
        setStep('verify', 'running');
        pushLog('[4/4] Verifying Windows PE executable headers, app.asar, and SHA-256 checksums...');
        const artifacts = collectReleaseArtifacts(resolved.root, resolved.id);
        const installer = artifacts.find((a) => a.kind === 'installer');
        if (!installer || !installer.validPeHeader) {
          throw new Error('Windows Setup.exe installer was not found or failed PE header verification.');
        }
        pushLog(`Verified ${installer.name} (${(installer.sizeBytes / (1024 * 1024)).toFixed(2)} MB) — Valid Windows PE/MZ binary.`);
        const unpackedExe = artifacts.find((a) => a.kind === 'executable');
        if (unpackedExe) {
          pushLog(`Verified ${unpackedExe.relativePath} (${(unpackedExe.sizeBytes / (1024 * 1024)).toFixed(2)} MB).`);
        }

        job.artifacts = artifacts;
        job.status = 'completed';
        job.completedAt = new Date().toISOString();
        job.durationMs = Date.now() - startTime;
        setStep('verify', 'completed', `${artifacts.length} verified Windows artifacts ready`);

        const historyEntry = createBuildHistoryEntry(job, analysis, targetArch);
        if (historyEntry) {
          appendServerBuildHistory(historyEntry);
        }

        emitter.emit('done', job);
      } catch (err: any) {
        const message = err?.message || 'Build failed unexpectedly.';
        pushLog(`ERROR: ${message}`);
        job.status = 'failed';
        job.error = message;
        job.completedAt = new Date().toISOString();
        job.durationMs = Date.now() - startTime;
        const activeStep = job.steps.find((s) => s.status === 'running');
        if (activeStep) {
          setStep(activeStep.id, 'failed', message);
        }
        emitter.emit('done', job);
      }
    })();

    res.json({ buildId, status: job.status });
  });

  // 8. Real-time Server-Sent Events stream for Electron-Builder terminal logs
  app.get('/api/build/:buildId/stream', (req, res) => {
    const job = buildJobs.get(req.params.buildId);
    if (!job) {
      return res.status(404).json({ error: 'Build job not found.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (event: string, payload: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    // Send immediate snapshot of current logs and steps
    sendEvent('init', job);

    if (job.status === 'completed' || job.status === 'failed') {
      sendEvent('done', job);
      res.end();
      return;
    }

    const emitter = buildEmitters.get(req.params.buildId);
    if (!emitter) {
      res.end();
      return;
    }

    const onLog = (payload: { line: string; timestamp: string }) => sendEvent('log', payload);
    const onStep = (payload: { steps: BuildJobStatus['steps'] }) => sendEvent('step', payload);
    const onDone = (finalJob: BuildJobStatus) => {
      sendEvent('done', finalJob);
      cleanup();
      res.end();
    };

    const heartbeat = setInterval(() => {
      res.write(': keep-alive\n\n');
    }, 15000);

    const cleanup = () => {
      clearInterval(heartbeat);
      emitter.off('log', onLog);
      emitter.off('step', onStep);
      emitter.off('done', onDone);
    };

    emitter.on('log', onLog);
    emitter.on('step', onStep);
    emitter.on('done', onDone);
    req.on('close', cleanup);
  });

  // 8a. Return recorded historical build durations grouped by project size
  app.get('/api/build/history', (_req, res) => {
    res.json({ history: loadServerBuildHistory() });
  });

  // 8b. Poll build status snapshot
  app.get('/api/build/:buildId', (req, res) => {
    const job = buildJobs.get(req.params.buildId);
    if (!job) {
      return res.status(404).json({ error: 'Build job not found.' });
    }
    res.json(job);
  });

  // 8c. Automatically install missing necessary packages after explicit user confirmation
  app.post('/api/packages/install', (req, res) => {
    try {
      const { projectId, packages } = req.body as {
        projectId?: string;
        packages?: Array<{ name: string; version?: string; target?: 'devDependencies' | 'dependencies' }>;
      };
      if (!Array.isArray(packages) || packages.length === 0) {
        return res.status(400).json({ error: 'Select at least one package to install.' });
      }

      const sanitizedPackages: Array<{ name: string; target: 'devDependencies' | 'dependencies' }> = [];
      for (const item of packages) {
        const cleanName = typeof item?.name === 'string' ? item.name.trim() : '';
        if (!cleanName || !VALID_NPM_PACKAGE_REGEX.test(cleanName)) {
          return res.status(400).json({ error: `Invalid npm package name: "${cleanName || '(empty)'}"` });
        }
        sanitizedPackages.push({
          name: cleanName,
          target: item.target === 'dependencies' ? 'dependencies' : 'devDependencies',
        });
      }

      const resolved = resolveProjectRoot(projectId);
      const installId = `pkg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const job: PackageInstallJobStatus = {
        installId,
        projectId: resolved.id,
        packages: sanitizedPackages.map((p) => p.name),
        status: 'running',
        startedAt: new Date().toISOString(),
        completedAt: null,
        error: null,
        logs: [],
      };

      const emitter = new EventEmitter();
      emitter.setMaxListeners(30);
      installJobs.set(installId, job);
      installEmitters.set(installId, emitter);

      const pushLog = (line: string) => {
        job.logs.push(line);
        if (job.logs.length > 600) job.logs.splice(0, job.logs.length - 600);
        emitter.emit('log', { line });
      };

      (async () => {
        try {
          const pkgJsonPath = path.join(resolved.root, 'package.json');
          if (!fs.existsSync(pkgJsonPath)) {
            const minimalPkg = {
              name: 'desktop-web-app',
              version: '1.0.0',
              private: true,
              main: 'electron/main.cjs',
              scripts: {},
              dependencies: {},
              devDependencies: {},
            };
            fs.writeFileSync(pkgJsonPath, JSON.stringify(minimalPkg, null, 2), 'utf-8');
            pushLog('Initialized package.json for static project.');
          }

          const existingPkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
          const declaredDeps = {
            ...(existingPkg.dependencies || {}),
            ...(existingPkg.devDependencies || {}),
          };

          const missingDeclared = sanitizedPackages.filter((p) => Boolean(declaredDeps[p.name]));
          const newDevPkgs = sanitizedPackages.filter((p) => !declaredDeps[p.name] && p.target === 'devDependencies');
          const newRuntimePkgs = sanitizedPackages.filter((p) => !declaredDeps[p.name] && p.target === 'dependencies');

          if (missingDeclared.length > 0) {
            pushLog(`Installing declared project packages (${missingDeclared.map((p) => p.name).join(', ')})...`);
            const code = await runCommandStreaming(
              'npm',
              ['install', '--no-audit', '--no-fund'],
              resolved.root,
              pushLog
            );
            if (code !== 0) {
              throw new Error(`npm install exited with code ${code}`);
            }
          }

          if (newDevPkgs.length > 0) {
            const names = newDevPkgs.map((p) => p.name);
            pushLog(`Installing devDependencies: ${names.join(', ')}...`);
            const code = await runCommandStreaming(
              'npm',
              ['install', '--save-dev', '--no-audit', '--no-fund', ...names],
              resolved.root,
              pushLog
            );
            if (code !== 0) {
              throw new Error(`npm install --save-dev exited with code ${code}`);
            }
          }

          if (newRuntimePkgs.length > 0) {
            const names = newRuntimePkgs.map((p) => p.name);
            pushLog(`Installing dependencies: ${names.join(', ')}...`);
            const code = await runCommandStreaming(
              'npm',
              ['install', '--save', '--no-audit', '--no-fund', ...names],
              resolved.root,
              pushLog
            );
            if (code !== 0) {
              throw new Error(`npm install --save exited with code ${code}`);
            }
          }

          pushLog(`Installed ${sanitizedPackages.length} package${sanitizedPackages.length === 1 ? '' : 's'} successfully.`);
          job.status = 'completed';
          job.completedAt = new Date().toISOString();
          emitter.emit('done', job);
        } catch (err: any) {
          const message = err?.message || 'Package installation failed.';
          pushLog(`ERROR: ${message}`);
          job.status = 'failed';
          job.error = message;
          job.completedAt = new Date().toISOString();
          emitter.emit('done', job);
        }
      })();

      res.json({ installId, status: job.status });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to start package installation.' });
    }
  });

  // 8d. Real-time SSE log stream for package installation
  app.get('/api/packages/install/:installId/stream', (req, res) => {
    const job = installJobs.get(req.params.installId);
    if (!job) {
      return res.status(404).json({ error: 'Install job not found.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (event: string, payload: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent('init', job);
    if (job.status === 'completed' || job.status === 'failed') {
      sendEvent('done', job);
      res.end();
      return;
    }

    const emitter = installEmitters.get(req.params.installId);
    if (!emitter) {
      res.end();
      return;
    }

    const onLog = (payload: { line: string }) => sendEvent('log', payload);
    const onDone = (finalJob: PackageInstallJobStatus) => {
      sendEvent('done', finalJob);
      cleanup();
      res.end();
    };
    const cleanup = () => {
      emitter.off('log', onLog);
      emitter.off('done', onDone);
    };

    emitter.on('log', onLog);
    emitter.on('done', onDone);
    req.on('close', cleanup);
  });

  app.get('/api/packages/install/:installId', (req, res) => {
    const job = installJobs.get(req.params.installId);
    if (!job) {
      return res.status(404).json({ error: 'Install job not found.' });
    }
    res.json(job);
  });

  // 9. List currently available Windows artifacts on disk
  app.get('/api/artifacts', (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : 'workspace';
      const resolved = resolveProjectRoot(projectId);
      const artifacts = collectReleaseArtifacts(resolved.root, resolved.id);
      const activeJob = latestBuildId ? buildJobs.get(latestBuildId) : null;
      res.json({
        projectId: resolved.id,
        artifacts,
        latestBuild: activeJob && activeJob.projectId === resolved.id ? activeJob : null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to inspect build artifacts.' });
    }
  });

  // 10. Download real Windows deliverables (installer .exe, unpacked .zip, or Electron project bundle .zip)
  app.get('/api/artifacts/download/:kind', (req, res) => {
    try {
      const kind = req.params.kind;
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : 'workspace';
      const resolved = resolveProjectRoot(projectId);
      const releaseDir = path.join(resolved.root, 'release');

      if (kind === 'installer') {
        if (!fs.existsSync(releaseDir)) {
          return res.status(404).json({ error: 'No Windows installer built yet.' });
        }
        const exeFile = fs.readdirSync(releaseDir).find((f) => f.toLowerCase().endsWith('.exe'));
        if (!exeFile) {
          return res.status(404).json({ error: 'Setup.exe not found in release folder.' });
        }
        const fullPath = path.join(releaseDir, exeFile);
        res.setHeader('Content-Disposition', `attachment; filename="${exeFile}"`);
        res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
        return res.sendFile(fullPath);
      }

      if (kind === 'unpacked') {
        const unpackedFolderName = ['win-unpacked', 'win-arm64-unpacked'].find((dirName) =>
          fs.existsSync(path.join(releaseDir, dirName))
        );
        if (!unpackedFolderName) {
          return res.status(404).json({ error: 'Unpacked Windows output folder not found.' });
        }
        const unpackedDir = path.join(releaseDir, unpackedFolderName);
        const zip = new AdmZip();
        zip.addLocalFolder(unpackedDir, unpackedFolderName);
        const buffer = zip.toBuffer();
        res.setHeader('Content-Disposition', `attachment; filename="${unpackedFolderName}.zip"`);
        res.setHeader('Content-Type', 'application/zip');
        return res.send(buffer);
      }

      if (kind === 'bundle') {
        const zip = new AdmZip();
        const includeItems = [
          'electron',
          'build',
          'electron-builder.yml',
          'build-windows.bat',
          'package.json',
          'vite.config.ts',
          'index.html',
        ];
        for (const item of includeItems) {
          const full = path.join(resolved.root, item);
          if (!fs.existsSync(full)) continue;
          const stat = fs.statSync(full);
          if (stat.isDirectory()) {
            zip.addLocalFolder(full, item);
          } else {
            zip.addLocalFile(full);
          }
        }
        const distPath = path.join(resolved.root, 'dist');
        if (fs.existsSync(distPath)) {
          zip.addLocalFolder(distPath, 'dist');
        }
        const buffer = zip.toBuffer();
        const safeName = sanitizeExecutableName(
          analyzeProjectDirectory(resolved.root, resolved.id, resolved.sourceType).projectName
        );
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}-electron-source.zip"`);
        res.setHeader('Content-Type', 'application/zip');
        return res.send(buffer);
      }

      res.status(400).json({ error: 'Unknown download kind.' });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Download failed.' });
    }
  });

  // Vite middleware for development or static serving for production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // When HMR/WS is disabled, serve a clean no-WebSocket @vite/client shim
    // so styles and modules load normally without failing WebSocket connection errors.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.join(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WinForge Desktop Packager server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
