import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ComponentStage } from '../../app/_components/player/ComponentStage';
import { accepts, type ComponentPackage } from '../../shared/component';
const data = JSON.parse(document.querySelector('#package')!.textContent!) as {
  pkg: ComponentPackage;
  resources: Record<string, string>;
};
function Preview() {
  const video = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState('');
  const [mediaTime, seek] = useState(0);
  const [mediaPaused, setPaused] = useState(true);
  const [duration, setDuration] = useState(0);
  const [active, setActive] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [results, setResults] = useState('');
  const [params, setParams] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(Object.entries(data.pkg.manifest.params).map(([k, v]) => [k, v.default])),
  );
  const { pkg, resources } = data;
  const [review, setReview] = useState<unknown>();
  const [readOnly, setReadOnly] = useState(false);
  function mount(view = false) {
    setReadOnly(view);
    setAttempt((x) => x + 1);
    setResults('');
    setActive(true);
  }
  function exit() {
    video.current?.pause();
    setActive(false);
    setResults('已安全退出');
  }
  return (
    <main>
      <header>
        <strong>
          {pkg.manifest.packageKey} · {pkg.manifest.packageVersion}
        </strong>{' '}
        <span>SDK 2.0.0 / 本地调试</span>
      </header>
      <label>
        本地视频（仅预览）
        <input
          type="file"
          accept="video/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            exit();
            if (src) URL.revokeObjectURL(src);
            setSrc(URL.createObjectURL(file));
            seek(0);
          }}
        />
      </label>
      <button
        disabled={!src}
        onClick={() => (video.current?.paused ? void video.current.play() : video.current?.pause())}
      >
        播放 / 暂停
      </button>
      <input
        aria-label="场景时间"
        type="range"
        min="0"
        max={duration}
        value={mediaTime}
        step="0.01"
        onChange={(e) => {
          if (video.current) video.current.currentTime = e.target.valueAsNumber;
        }}
      />
      {mediaTime.toFixed(2)} 秒
      <section
        className="stage"
        style={{
          height: 'auto',
          aspectRatio: video.current?.videoWidth
            ? String(video.current.videoWidth / video.current.videoHeight)
            : '16/9',
        }}
      >
        {src && (
          <video
            key={src}
            ref={video}
            playsInline
            muted
            src={src}
            style={{ position: 'absolute', width: '100%', height: '100%' }}
            onPause={() => setPaused(true)}
            onPlay={() => setPaused(false)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
          />
        )}
        {active ? (
          <ComponentStage
            channel={'dev-' + attempt}
            pkg={pkg}
            params={params}
            resources={resources}
            review={readOnly ? review : undefined}
            readOnly={readOnly}
            onCancel={exit}
            onExit={exit}
            mediaTime={mediaTime}
            mediaPaused={mediaPaused}
            startTime={0}
            duration={duration || 60}
            onMedia={async (action: 'pause' | 'resume' | 'seek', time?: number) => {
              const v = video.current;
              if (!v) throw Error('请先选择本地视频');
              if (action === 'pause') v.pause();
              else if (action === 'resume') await v.play();
              else if (typeof time === 'number' && time >= 0 && time <= duration) v.currentTime = time;
              else throw Error('时间超出视频范围');
              return v.currentTime;
            }}
            onSubmit={(outputs, trace, result?: string) => {
              if (!result || !pkg.manifest.exits?.includes(result)) return '未声明此出口';
              const schema = pkg.manifest.outputs;
              if (
                Object.keys(outputs).length !== Object.keys(schema).length ||
                Object.entries(schema).some(([k, s]) => !accepts(s, outputs[k]))
              )
                return '输出字段与清单不一致';
              const limit = pkg.manifest.review;
              if (
                trace !== undefined &&
                (!limit ||
                  !Array.isArray(trace) ||
                  trace.length > limit.maxItems ||
                  new TextEncoder().encode(JSON.stringify(trace)).length > 16384 ||
                  trace.some((v) =>
                    limit.type === 'numberList'
                      ? !Number.isFinite(v)
                      : !v ||
                        Object.keys(v).length !== 2 ||
                        ![v.x, v.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
                  ))
              )
                return '回看数据与清单不一致';
              video.current?.pause();
              setResults('已提交 · ' + result + ' · ' + JSON.stringify(outputs));
              setReview(trace);
              setActive(false);
            }}
          />
        ) : (
          <div role="status" style={{ position: 'relative', background: '#142339', padding: 6 }}>
            {results || '调整参数后点击开始预览。无需网络或账号。'}
          </div>
        )}
      </section>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mount();
        }}
      >
        {Object.entries(pkg.manifest.params).map(([key, p]) => (
          <label key={key}>
            {p.label || key}
            <input
              type={p.type === 'label' ? 'text' : 'number'}
              name={key}
              value={String(params[key])}
              required={p.type !== 'label'}
              maxLength={500}
              {...(p.type === 'label'
                ? {}
                : { min: p.min, max: p.max, step: p.type === 'integer' ? 1 : 'any' })}
              onChange={(e) =>
                setParams({
                  ...params,
                  [key]:
                    p.type === 'label' ? e.target.value : e.target.value === '' ? '' : e.target.valueAsNumber,
                })
              }
            />
          </label>
        ))}
        {active && (
          <button type="button" onClick={exit}>
            退出测试
          </button>
        )}
        <button>{active ? '应用并重新预览' : '开始预览'}</button>
        {review !== undefined && (
          <button type="button" onClick={() => mount(true)}>
            回看
          </button>
        )}
      </form>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Preview />);
