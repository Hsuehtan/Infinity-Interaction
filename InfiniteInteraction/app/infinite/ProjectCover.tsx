'use client';
import { Film } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { TimelineMediaClip } from '../_types';
import type { CloudProject } from './model';
import './project-ui.css';

function firstVisual(project: CloudProject) {
  const start = project.graph.nodes.find(node => node.data.type === 'start') ?? project.graph.nodes[0];
  const tracks = start?.data.timeline?.tracks.filter(track => track.type === 'media' && !track.hidden && track.mediaRole !== 'audio') ?? [];
  const clips = tracks.flatMap(track => track.clips.filter((clip): clip is TimelineMediaClip =>
    (clip.type === 'image' || clip.type === 'video') && clip.enabled !== false && !clip.hidden && !!clip.assetId
  ).map(clip => ({ clip, overlay: track.mediaRole === 'overlay' })));
  return clips.sort((a, b) => Number(a.overlay) - Number(b.overlay) || a.clip.startTime - b.clip.startTime)[0]?.clip;
}

function StillFrame({src, onError}: {src:string; onError:()=>void}) {
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!video.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(video.current);
    return () => observer.disconnect();
  }, []);
  return <video ref={video} muted playsInline preload="metadata" src={visible || typeof IntersectionObserver === 'undefined' ? src : undefined} onError={onError}/>;
}

export default function ProjectCover({project}: {project:CloudProject}) {
  const clip = firstVisual(project);
  // Only authenticated project media can be used here, never an imported clip's raw src.
  const url = clip && '/api/projects/' + encodeURIComponent(project.id) + '/assets/' + encodeURIComponent(clip.assetId!) + '/content';
  const [failed, setFailed] = useState('');
  return <span className="project-visual" aria-hidden="true">
    {!url || failed === url ? <Film size={30} strokeWidth={1.4}/> :
      clip.type === 'video'
        ? <StillFrame src={url + '#t=' + Math.max(.001, clip.freezeFrameTime ?? clip.sourceStart ?? 0)} onError={() => setFailed(url)}/>
        : <img alt="" src={url} loading="lazy" decoding="async" onError={() => setFailed(url)}/>}
  </span>;
}
