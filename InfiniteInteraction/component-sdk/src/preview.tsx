import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ComponentStage } from '../../app/_components/player/ComponentStage';
import { accepts, type ComponentPackage } from '../../shared/component';
const data = JSON.parse(document.querySelector('#package')!.textContent!) as {
  pkg: ComponentPackage;
  resources: Record<string, string>;
};
function Preview() {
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
    setActive(false);
    setResults('已安全退出');
  }
  return (
    <main>
      <header>
        <strong>
          {pkg.manifest.packageKey} · {pkg.manifest.packageVersion}
        </strong>{' '}
        <span>SDK 1.0.0 / 本地调试</span>
      </header>
      <section className="stage">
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
            onSubmit={(outputs, trace) => {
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
              setResults('已提交 · ' + JSON.stringify(outputs));
              setReview(trace);
              setActive(false);
            }}
          />
        ) : (
          <div role="status">{results || '调整参数后点击开始预览。无需网络或账号。'}</div>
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
                    p.type === 'label'
                      ? e.target.value
                      : e.target.value === ''
                        ? ''
                        : e.target.valueAsNumber,
                })
              }
            />
          </label>
        ))}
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
