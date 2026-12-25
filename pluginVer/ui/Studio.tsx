// Adapted from InfiniteInteraction/app/infinite/Workbench.tsx, view === 'studio'.
import React from 'react';
import { ArrowLeft, Play } from 'lucide-react';
import { Button } from './app/_components/ui/button';
import { useEditorStore } from './app/_store/useEditorStore';
import Timeline from './app/_features/node-timeline/components/NodeTimelineEditor';
import { nodeTitle, type CloudProject } from './app/infinite/model';

type Props = {
  project: CloudProject;
  codes?: Map<string,string>;
  onGameplayChange?: React.ComponentProps<typeof Timeline>['onGameplayChange'];
  onOpenAchievements?: () => void;
  saving: boolean;
  dirty: boolean;
  onBack(): void;
  onAssets(): void;
  onPreview(nodeId?: string | null, clipId?: string): void;
  onHistory(action: 'undo' | 'redo'): void;
};

export default function Studio({project, codes, dirty, saving, onHistory, onPreview, onBack, onAssets, onGameplayChange, onOpenAchievements}: Props) {
  const selectedId = useEditorStore(s => s.selectedNodeId);
  const scene = project.graph.nodes.find(n => n.id === selectedId);
  return <div className="native-workspace">
    <div className="ii-ui ii-editor-header">
      <Button size="sm" className="back-link" onClick={onBack}><ArrowLeft size={16}/>返回故事画布</Button>
      <Button size="sm" className="scene-preview" disabled={!scene || saving} onClick={() => onPreview(selectedId)}>
        <Play size={15}/>试玩当前场景
      </Button>
      {scene && <><strong title={nodeTitle(scene)}>{nodeTitle(scene)}</strong><small>{codes?.get(scene.id)}</small></>}
    </div>
    <div className="native-timeline">
      <Timeline onGameplayChange={onGameplayChange} onOpenAchievements={onOpenAchievements} sceneCodes={codes} checkpoints={project.checkpoints}
            achievementSystem={project.achievements && {...project.achievements,assetUrls:Object.fromEntries(project.assets.map(a=>[a.id,a.path]))}}
            onRequestMediaClip={onAssets}
            historyControls={{
              undo: () => onHistory('undo'), redo: () => onHistory('redo'),
              canUndo: !saving && (project.canUndo || dirty),
              canRedo: !saving && !dirty && project.canRedo,
            }}/>
    </div>
  </div>;
}
