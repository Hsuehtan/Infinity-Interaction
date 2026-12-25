import type { OpenFMVAsset } from '../_types';
export type MediaAsset = OpenFMVAsset & { status: 'pending'|'processing'|'ready'|'failed'; error: string|null; usage?:{draft:Array<{kind:string;nodeId?:string;clipId?:string;referenceId?:string;label:string}>;publishedVersions:number;generatedJobs:number;generationReferences:number;historyCommands?:number} };
export type MediaListing = { assets: MediaAsset[]; limits: { maxBytes: number; maxSeconds: number; mimeTypes: string[] } };
