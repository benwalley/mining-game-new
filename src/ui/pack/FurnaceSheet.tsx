import { furnaceView, type FurnaceView, type PackItemView } from '../stores/gameStore';
import type { PackActions } from './packActions';

/**
 * A furnace open along the bottom of the screen. Time keeps running, so the
 * fire visibly climbs in the gauge (and in the furnace's mouth above) while
 * you push the air up or down. Tap a pack stack to load it; tap a slot to take
 * it back out.
 */
export function FurnaceSheet({ actions }: { actions: PackActions }) {
  const f = furnaceView.value;
  if (!f) return null;
  return (
    <div
      class={`sheet furnace-sheet interactive${f.danger ? ' danger' : ''}`}
      role="dialog"
      aria-label={f.name}
    >
      <header class="furnace-head">
        <div>
          <div class="sheet-title">{f.name}</div>
          <div class="furnace-status">{f.status}</div>
        </div>
        <button class="sheet-done" onClick={() => actions.closeFurnace()}>
          Done
        </button>
      </header>

      <Gauge f={f} />

      <label class="furnace-air">
        <span>Air</span>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(f.draft * 100)}
          onInput={(e) => actions.furnaceDraft(Number(e.currentTarget.value) / 100)}
        />
        <b>{Math.round(f.draft * 100)}%</b>
      </label>

      <div class="furnace-slots">
        <Slot
          label="Ore"
          item={f.ore}
          empty="Add ore"
          onTap={(i) => actions.furnaceUnload('ore', i.numId)}
          progress={f.ore ? f.progress : null}
          note={f.secondsEach > 0 ? `${f.secondsEach.toFixed(1)} s each` : null}
        />
        <Slot
          label="Fuel"
          item={f.fuel}
          empty={f.burning ? 'Last of it' : 'Add fuel'}
          onTap={(i) => actions.furnaceUnload('fuel', i.numId)}
          lit={f.burning}
        />
        <div class="furnace-slot out">
          <small>Ingots</small>
          {f.out.length === 0 ? (
            <span class="furnace-empty">None yet</span>
          ) : (
            f.out.map((i) => (
              <button
                key={i.numId}
                class="furnace-item"
                onClick={() => actions.furnaceUnload('out', i.numId)}
              >
                <img src={i.icon} class="tile-icon" alt="" draggable={false} />
                <b>{i.count}</b>
              </button>
            ))
          )}
        </div>
      </div>

      <div class="furnace-pack">
        {f.loadable.length === 0 ? (
          <span class="furnace-empty">No ore or fuel in your pack</span>
        ) : (
          f.loadable.map((i) => (
            <button key={i.numId} class="furnace-item" onClick={() => actions.furnaceLoad(i.numId)}>
              <img src={i.icon} class="tile-icon" alt="" draggable={false} />
              <span class="stack-name">{i.name}</span>
              <b>{i.count}</b>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/** Colour for a temperature: dull red when warm, through orange and gold to near white. */
function fireColor(t: number): string {
  if (t < 250) return '#6b2b22';
  if (t < 450) return '#c4452c';
  if (t < 650) return '#e8742a';
  if (t < 850) return '#f0b440';
  return '#fbeec0';
}

/**
 * The temperature as a bar. A red zone shows where the walls give out, a gold
 * mark where the ore melts, and a small arrow where the fire is heading, which
 * jumps as soon as the air changes so the effect of the slider is plain.
 */
function Gauge({ f }: { f: FurnaceView }) {
  const pct = (t: number) => `${Math.max(0, Math.min(100, (t / f.scale) * 100))}%`;
  return (
    <div class="furnace-gauge">
      <div class="gauge-read">
        <b style={{ color: fireColor(f.temp) }}>{f.temp}°</b>
        {f.target !== f.temp && (
          <small>
            {f.target > f.temp ? '▲' : '▼'} {f.target}°
          </small>
        )}
      </div>
      <div class="gauge-bar">
        <div class="gauge-danger" style={{ left: pct(f.hold) }} />
        <div class="gauge-fill" style={{ width: pct(f.temp), background: fireColor(f.temp) }} />
        {f.melt !== null && (
          <div class="gauge-melt" style={{ left: pct(f.melt) }}>
            <span>melts {f.melt}°</span>
          </div>
        )}
        <div class="gauge-hold" style={{ left: pct(f.hold) }}>
          <span>walls {f.hold}°</span>
        </div>
        <div class="gauge-target" style={{ left: pct(f.target) }} />
      </div>
      {f.strain > 0 && (
        <div class="gauge-strain" aria-label="Cracking">
          <div style={{ width: `${Math.round(f.strain * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

function Slot(props: {
  label: string;
  item: PackItemView | null;
  empty: string;
  onTap(item: PackItemView): void;
  progress?: number | null;
  note?: string | null;
  lit?: boolean;
}) {
  const { item } = props;
  return (
    <div class={`furnace-slot${props.lit ? ' lit' : ''}`}>
      <small>{props.label}</small>
      {item ? (
        <button class="furnace-item" onClick={() => props.onTap(item)}>
          <img src={item.icon} class="tile-icon" alt="" draggable={false} />
          <b>{item.count}</b>
        </button>
      ) : (
        <span class="furnace-empty">{props.empty}</span>
      )}
      {props.progress != null && (
        <div class="furnace-progress">
          <div style={{ width: `${Math.round(props.progress * 100)}%` }} />
        </div>
      )}
      {props.note && <small class="furnace-note">{props.note}</small>}
    </div>
  );
}
