import { useState } from 'preact/hooks';
import { furnaceView, type FurnaceView, type PackItemView } from '../stores/gameStore';
import type { PackActions } from './packActions';

/**
 * A furnace open along the bottom of the screen. Time keeps running, so the
 * fire visibly climbs in the gauge (and in the furnace's mouth above) while
 * you push the air up or down. Tap a pack stack to load it; tap a slot to take
 * it back out. Ingots of two or more metals turn the ore slot into a crucible,
 * with a slider per metal for the mix. A kiln is the same sheet with minerals
 * in place of ingots, and fires a mix of one mineral or many.
 */
export function FurnaceSheet({ actions }: { actions: PackActions }) {
  const f = furnaceView.value;
  if (!f) return null;
  const kiln = f.station === 'kiln';
  const loaded = f.metals.reduce((n, m) => n + m.item.count, 0);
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
        {f.metals.length ? (
          <div class="furnace-slot crucible">
            <small>{kiln ? 'Mix' : 'Crucible'}</small>
            <b class="crucible-count">{kiln ? `${loaded} in` : `${loaded} ingots`}</b>
            {f.mix && (
              <div class="furnace-progress">
                <div style={{ width: `${Math.round(f.progress * 100)}%` }} />
              </div>
            )}
            {f.secondsEach > 0 && (
              <small class="furnace-note">{f.secondsEach.toFixed(1)} s each</small>
            )}
          </div>
        ) : kiln ? (
          <Slot label="Mix" item={null} empty="Add clay, sand or stone" onTap={() => {}} />
        ) : (
          <Slot
            label="Ore"
            item={f.ore}
            empty="Add ore or ingots"
            onTap={(i) => actions.furnaceUnload('ore', i.numId)}
            progress={f.ore ? f.progress : null}
            note={f.secondsEach > 0 ? `${f.secondsEach.toFixed(1)} s each` : null}
          />
        )}
        <Slot
          label="Fuel"
          item={f.fuel}
          empty={f.burning ? 'Last of it' : 'Add fuel'}
          onTap={(i) => actions.furnaceUnload('fuel', i.numId)}
          lit={f.burning}
        />
        <div class="furnace-slot out">
          <small>{kiln ? 'Fired' : 'Ingots'}</small>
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
          <span class="furnace-empty">
            {kiln
              ? 'No clay, sand, quartz, stone or fuel in your pack'
              : 'No ore, ingots or fuel in your pack'}
          </span>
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

      {f.metals.length > 0 && <Mix f={f} actions={actions} />}
      {f.lastCast && <LastCast f={f} actions={actions} />}
    </div>
  );
}

/**
 * A slider per metal in the crucible. Moving one makes the others give way in
 * proportion, so the mix always adds up to 100%. Saved mixes set them all at once.
 */
function Mix({ f, actions }: { f: FurnaceView; actions: PackActions }) {
  return (
    <section class="furnace-mix">
      {f.metals.map(({ item, share }) => (
        <div key={item.numId} class="mix-row">
          <button
            class="mix-take"
            aria-label={`Take the ${item.name.toLowerCase()} out`}
            onClick={() => actions.furnaceUnload('metals', item.numId)}
          >
            <img src={item.icon} class="tile-icon" alt="" draggable={false} />
            <b>{item.count}</b>
          </button>
          <span class="mix-name">{item.name.replace(/ ingot$/, '')}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={share}
            style={{ accentColor: item.color }}
            aria-label={`${item.name} share`}
            onInput={(e) => actions.furnaceShare(item.numId, Number(e.currentTarget.value))}
          />
          <b>{share}%</b>
        </div>
      ))}
      {f.mix && (
        <div class="mix-sum">
          {f.mix.known ? <b>{f.mix.known}: </b> : null}
          {f.mix.name}
          {f.mix.kind !== undefined && (
            <span class={`mix-kind${f.mix.kind ? '' : ' fails'}`}>
              {f.mix.kind ? `fires to ${f.mix.kind.toLowerCase()}` : 'won’t hold together'}
            </span>
          )}
          {f.mix.melt !== null && f.mix.kind !== null && <small> · needs {f.mix.melt}°</small>}
        </div>
      )}
      {f.recipes.length > 0 && (
        <div class="mix-recipes">
          {f.recipes.map((r) => (
            <span key={r.name} class="recipe-chip">
              <button
                disabled={!r.ready}
                title={r.parts}
                onClick={() => actions.furnaceRecipe(r.name)}
              >
                {r.name}
              </button>
              <button
                class="recipe-forget"
                aria-label={`Forget ${r.name}`}
                onClick={() => actions.forgetRecipe(r.name)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

const QUALITY: Record<NonNullable<FurnaceView['lastCast']>['quality'], string> = {
  excellent: 'Superb: right on the sweet spot',
  good: 'Good: close to something',
  ordinary: 'Ordinary',
  brittle: 'Brittle: too many metals, badly balanced',
};
const KILN_BRITTLE = 'Crumbly: too many minerals, badly balanced';

/**
 * The alloy that just came out, against the plain average of its metals, so
 * the world's twist shows. Name it to keep its mix as a recipe.
 */
function LastCast({ f, actions }: { f: FurnaceView; actions: PackActions }) {
  const cast = f.lastCast!;
  const [name, setName] = useState('');
  return (
    <section class={`alloy-card q-${cast.quality}`}>
      <div class="alloy-head">
        <img src={cast.item.icon} class="tile-icon" alt="" draggable={false} />
        <div>
          <div class="alloy-name">{cast.item.name}</div>
          <small class="alloy-quality">
            {cast.quality === 'brittle' && f.station === 'kiln'
              ? KILN_BRITTLE
              : QUALITY[cast.quality]}
          </small>
        </div>
      </div>
      <div class="alloy-stats">
        {cast.stats.map((st) => (
          <div key={st.label}>
            <small>{st.label}</small>
            <b>{st.value}</b>
            <i class={st.better === null ? '' : st.better ? 'up' : 'down'}>
              {st.change === 0 ? '·' : `${st.change > 0 ? '+' : ''}${st.change}%`}
            </i>
          </div>
        ))}
      </div>
      {!cast.named && (
        <form
          class="alloy-save"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            actions.nameAlloy(cast.alloy, name);
            setName('');
          }}
        >
          <input
            type="text"
            maxLength={24}
            placeholder="Name it to save the mix"
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
          />
          <button type="submit" disabled={!name.trim()}>
            Save
          </button>
        </form>
      )}
    </section>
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
            <span>
              {f.station === 'kiln' ? 'fires' : 'melts'} {f.melt}°
            </span>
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
