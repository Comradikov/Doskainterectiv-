import type { Geometry } from './geometry';

const groups = { median: 'Медианы', altitude: 'Высоты', circumcircle: 'Описанная окружность' } as const;
export function ConstructionPanel({
  model,
  change,
}: {
  model: Geometry;
  change: (g: Geometry) => void;
}) {
  return (
    <section className="popover construction-panel" aria-label="Вид чертежа">
      {Object.entries(groups).map(([kind, label]) => {
        const nodes = model.nodes.filter((n) => n.kind === kind);
        if (!nodes.length) return null;
        return (
          <label className="sheet-row" key={kind}>
            {label}
            <input
              type="checkbox"
              checked={nodes.every((n) => !n.hidden)}
              onChange={(e) =>
                change({
                  ...model,
                  nodes: model.nodes.map((n) =>
                    n.kind === kind ? { ...n, hidden: !e.target.checked } : n,
                  ),
                })
              }
            />
          </label>
        );
      })}
      <label className="sheet-row">
        Измерения
        <input
          type="checkbox"
          checked={model.measurements}
          onChange={(e) => change({ ...model, measurements: e.target.checked })}
        />
      </label>
      <label className="sheet-row">
        Отметки равенства и углов
        <input
          type="checkbox"
          checked={model.marks}
          onChange={(e) => change({ ...model, marks: e.target.checked })}
        />
      </label>
    </section>
  );
}
