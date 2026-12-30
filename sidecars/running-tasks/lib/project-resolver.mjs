import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

const PROJECT_CACHE_TTL_MILLISECONDS = 15000;
const UNASSIGNED_PROJECT_ID = 'outside-of-project';
const FILE_URI_PREFIX = 'file://';

let cachedProjectsMap = new Map();
let cachedProjectsLoadedAt = 0;

function resolveProjectsDirectory() {
  const customGeminiHome = (process.env.GEMINI_HOME || '').trim();
  const geminiRootDirectory = customGeminiHome || join(homedir(), '.gemini');
  return join(geminiRootDirectory, 'config', 'projects');
}

function decodeFolderUri(folderUri) {
  if (typeof folderUri !== 'string') {
    return '';
  }
  let normalizedPath = folderUri.trim();
  if (!normalizedPath) {
    return '';
  }
  if (normalizedPath.startsWith(FILE_URI_PREFIX)) {
    normalizedPath = normalizedPath.slice(FILE_URI_PREFIX.length);
  }
  try {
    normalizedPath = decodeURIComponent(normalizedPath);
  } catch (exception) {
    console.warn('[running-tasks] Failed to decode folder URI, using raw path:', folderUri, exception.message);
  }
  return normalizedPath.replace(/\/+$/, '');
}

function extractFolderPaths(projectDefinition) {
  const resources = projectDefinition?.projectResources?.resources;
  if (!Array.isArray(resources)) {
    return [];
  }
  const paths = [];
  for (const resource of resources) {
    const directFolderUri = typeof resource?.folderUri === 'string' ? resource.folderUri : '';
    if (directFolderUri) {
      paths.push(decodeFolderUri(directFolderUri));
    }
    const gitFolderUri = typeof resource?.gitFolder?.folderUri === 'string'
      ? resource.gitFolder.folderUri
      : '';
    if (gitFolderUri) {
      paths.push(decodeFolderUri(gitFolderUri));
    }
  }
  return paths.filter(Boolean);
}

function readProjectsFromDisk() {
  const projectsDirectory = resolveProjectsDirectory();
  const projectLookupMap = new Map();
  if (!existsSync(projectsDirectory)) {
    return projectLookupMap;
  }

  let directoryEntries;
  try {
    directoryEntries = readdirSync(projectsDirectory);
  } catch (exception) {
    console.warn('[running-tasks] Unable to list projects directory:', projectsDirectory, exception.message);
    return projectLookupMap;
  }

  for (const fileName of directoryEntries) {
    if (!fileName.endsWith('.json')) {
      continue;
    }
    const filePath = join(projectsDirectory, fileName);
    try {
      const fileContent = readFileSync(filePath, 'utf8');
      const projectDefinition = JSON.parse(fileContent);
      // Sidecar entries are internal pseudo-projects managed by Antigravity, not user workspaces.
      if (!projectDefinition || typeof projectDefinition !== 'object' || projectDefinition.sidecar) {
        continue;
      }
      const projectId = typeof projectDefinition.id === 'string' && projectDefinition.id.trim()
        ? projectDefinition.id.trim()
        : fileName.slice(0, -'.json'.length);
      const projectName = typeof projectDefinition.name === 'string'
        ? projectDefinition.name.trim()
        : '';
      const folderPaths = extractFolderPaths(projectDefinition);
      if (!projectId) {
        continue;
      }
      projectLookupMap.set(projectId, {
        projectId,
        projectName: projectName || projectId.slice(0, 8),
        folderPath: folderPaths[0] || '',
        folderPaths,
        isUnassigned: false,
      });
    } catch (exception) {
      console.warn('[running-tasks] Skipping unreadable project file:', fileName, exception.message);
    }
  }

  return projectLookupMap;
}

/**
 * Loads project metadata from ~/.gemini/config/projects with a short TTL cache
 * so newly created projects appear without restarting the sidecar.
 */
export function loadProjectDirectory(forceRefresh = false) {
  const currentTime = Date.now();
  if (!forceRefresh && cachedProjectsLoadedAt > 0 && currentTime - cachedProjectsLoadedAt < PROJECT_CACHE_TTL_MILLISECONDS) {
    return cachedProjectsMap;
  }
  cachedProjectsMap = readProjectsFromDisk();
  cachedProjectsLoadedAt = currentTime;
  return cachedProjectsMap;
}

export function resolveProjectMetadata(rawProjectId, projectDirectory) {
  const normalizedProjectId = typeof rawProjectId === 'string' ? rawProjectId.trim() : '';
  if (!normalizedProjectId || normalizedProjectId === UNASSIGNED_PROJECT_ID) {
    return {
      projectId: UNASSIGNED_PROJECT_ID,
      projectName: '',
      folderPath: '',
      isUnassigned: true,
    };
  }

  const matchedProject = projectDirectory.get(normalizedProjectId);
  if (matchedProject) {
    return matchedProject;
  }

  return {
    projectId: normalizedProjectId,
    projectName: normalizedProjectId.slice(0, 8),
    folderPath: '',
    isUnassigned: false,
  };
}

/**
 * Matches a process's working directory against known Antigravity project folders,
 * preferring the deepest matching folder path.
 */
export function resolveProjectByWorkingDirectory(workingDirectory, projectDirectory) {
  const normalizedCwd = typeof workingDirectory === 'string'
    ? workingDirectory.trim().replace(/\/+$/, '')
    : '';
  if (!normalizedCwd) {
    return {
      projectId: UNASSIGNED_PROJECT_ID,
      projectName: '',
      folderPath: '',
      isUnassigned: true,
    };
  }

  let bestMatch = null;
  let bestPrefixLength = -1;

  for (const projectInfo of projectDirectory.values()) {
    const candidatePaths = Array.isArray(projectInfo.folderPaths) && projectInfo.folderPaths.length > 0
      ? projectInfo.folderPaths
      : (projectInfo.folderPath ? [projectInfo.folderPath] : []);

    for (const folderPath of candidatePaths) {
      if (normalizedCwd === folderPath || normalizedCwd.startsWith(`${folderPath}/`)) {
        if (folderPath.length > bestPrefixLength) {
          bestPrefixLength = folderPath.length;
          bestMatch = projectInfo;
        }
      }
    }
  }

  if (bestMatch) {
    return bestMatch;
  }

  const directoryBaseName = basename(normalizedCwd);
  return {
    projectId: `cwd:${normalizedCwd}`,
    projectName: directoryBaseName || normalizedCwd,
    folderPath: normalizedCwd,
    isUnassigned: false,
  };
}
