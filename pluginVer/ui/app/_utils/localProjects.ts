import type { OpenFMVProject } from '../_types';

// The timeline's session repository reads the same in-memory snapshot as the workbench.
// The host owns the project file. Neither Electron nor browser storage is a second writer.
let project: OpenFMVProject | null = null;

export function configureCloudProjectCache(snapshot: OpenFMVProject | null) {
  project = snapshot;
}

export function getLocalProject(id: string | null | undefined) {
  return id && project?.id === id ? project : null;
}

export async function saveLocalProject(_snapshot: OpenFMVProject): Promise<OpenFMVProject> {
  throw new Error('请通过工作台保存当前工程。');
}
