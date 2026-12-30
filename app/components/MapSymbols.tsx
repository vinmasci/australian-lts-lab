import type { Dispatch, SetStateAction } from 'react';

export const PATH_COLOURS = {
  mtb: '#a855f7',
  unconfirmed: '#ec4899',
  walk: '#6b7280',
  act: '#475569',
};

type Toggle = readonly [boolean, Dispatch<SetStateAction<boolean>>];
type Layer = 'inferred' | 'mtb' | 'unconfirmed' | 'walk' | 'act' | 'crossing';
type SymbolRow = {
  id: Layer | 'scored' | 'unsealed' | 'community' | 'routeWalk' | 'selection';
  label: string;
  detail: string;
  colour: string;
  dash?: string;
  edge?: string;
  toggle?: Toggle;
};

function Sample({ row }: { row: SymbolRow }) {
  const point = row.id === 'crossing';
  const opacity = row.id === 'inferred' ? 0.48 : row.id === 'scored' ? 0.65 : 1;
  return (
    <svg className="map-sample" viewBox="0 0 44 30" aria-hidden="true">
      <path d="M-2 19 46 11" stroke="#deded4" strokeWidth="8" />
      {row.edge && <path d="M-2 19 46 11" stroke={row.edge} strokeWidth="10" />}
      <path d="M-2 19 46 11" stroke={row.colour} strokeDasharray={row.dash} strokeWidth={point ? 2 : 5} opacity={opacity} />
      {point && <circle cx="22" cy="15" r="6" fill={row.colour} stroke="white" strokeWidth="2" />}
    </svg>
  );
}

export function MapSymbols({ guide, layers, roadColour }: {
  guide: boolean;
  layers: Partial<Record<Layer, Toggle>>;
  roadColour: string;
}) {
  const rows: SymbolRow[] = [
    { id: 'scored', label: 'Road or path', detail: 'A solid line shows the traffic stress score.', colour: roadColour },
    { id: 'inferred', label: 'Inferred / low-confidence roads', detail: 'Faint dashes mark a less certain score. Tap a road to check for estimated speeds or lane counts.', colour: roadColour, dash: '10 7.5', toggle: layers.inferred },
    { id: 'unsealed', label: 'Unsealed surface', detail: 'Dashes on a white strip indicate an unsealed surface. The colour still shows stress.', colour: roadColour, dash: '10 7.5', edge: '#fff' },
    { id: 'crossing', label: 'Crossing points', detail: 'A dot shows the crossing’s own score, which may differ from the road’s.', colour: roadColour, toggle: layers.crossing },
    { id: 'unconfirmed', label: 'Cycling unconfirmed', detail: 'Pink dashes mark a path where cycling suitability is uncertain. Check access and signs.', colour: PATH_COLOURS.unconfirmed, dash: '5.5 6.25', edge: '#fff', toggle: layers.unconfirmed },
    { id: 'mtb', label: 'Mountain bike trails', detail: 'Purple dashes mark trails tagged for mountain biking in OpenStreetMap.', colour: PATH_COLOURS.mtb, dash: '5.5 6.25', edge: '#fff', toggle: layers.mtb },
    { id: 'walk', label: 'Dismount / walk bike', detail: 'Grey dashes mark a link mapped for walking your bike. It has no stress score.', colour: PATH_COLOURS.walk, dash: '7.5 5', edge: '#fff', toggle: layers.walk },
    { id: 'act', label: 'ACT paths and forestry tracks', detail: 'Slate dashes mark tracks where bike access alone does not confirm suitability.', colour: PATH_COLOURS.act, dash: '5.5 6.25', edge: '#fff', toggle: layers.act },
    { id: 'community', label: 'Community updates', detail: 'A bold line edged in white shows a published rating or path correction. Solid grey means walking and purple means mountain biking.', colour: roadColour, edge: '#fff' },
    { id: 'selection', label: 'Selected road', detail: 'The dark highlight marks your selection. The panel shows its score.', colour: '#111827' },
    { id: 'routeWalk', label: 'Walking on a route', detail: 'On a planned route, a blue outline around grey means walk your bike. Other route colours follow the stress scale.', colour: '#8fa3b8', edge: '#559cf8' },
  ];
  return (
    <section className="map-symbols" tabIndex={guide ? -1 : undefined} aria-label="Lines and symbols">
      <h3>Lines and symbols</h3>
      {guide && <p>Blue examples can appear in any stress colour. Use the switches to change what’s visible on the map.</p>}
      {rows.map(row => {
        if ((!guide && !row.toggle) || (row.id === 'act' && !row.toggle)) return null;
        const content = <>
          <Sample row={row} />
          <span><strong>{row.label}</strong>{guide && <span>{row.detail}</span>}</span>
        </>;
        const toggle = row.toggle;
        return toggle ? (
          <label className="map-symbol" key={row.id}>
            {content}
            <input type="checkbox" role="switch" aria-label={'Show ' + (row.id === 'act' ? row.label : row.label.toLowerCase())} checked={toggle[0]} onChange={event => toggle[1](event.target.checked)} />
          </label>
        ) : <div className="map-symbol" key={row.id}>{content}</div>;
      })}
    </section>
  );
}
