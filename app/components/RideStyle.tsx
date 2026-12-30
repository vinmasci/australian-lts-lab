'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Bike, Check, ChevronDown, Leaf, Milestone, Trees } from 'lucide-react';
import { LTS_ROUTE_PROFILES, type LtsRoutingProfile } from '@/lib/lts-route-profiles';

const styles = Object.keys(LTS_ROUTE_PROFILES) as LtsRoutingProfile[];
const icons = { cyalts: Leaf, cyabikepath: Trees, cyabalanced: Bike, cyaroads: Milestone };
const hints = {
  cyalts: 'Quieter routes. No LTS 4.5.',
  cyabikepath: 'Cycleways and shared paths.',
  cyabalanced: 'Paths, lanes and local streets.',
  cyaroads: 'Direct, with possible high stress.',
};

export function RideStyle({ profile, onChange }: {
  profile: LtsRoutingProfile;
  onChange: (profile: LtsRoutingProfile) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const open = cursor !== null;
  const selected = styles.indexOf(profile);
  const Icon = icons[profile];
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setCursor(null);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  useEffect(() => {
    if (cursor === null) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(id + cursor)?.scrollIntoView({block:'nearest'});
    });
    return () => cancelAnimationFrame(frame);
  }, [cursor, id]);

  function choose(index: number) {
    setCursor(null);
    trigger.current?.focus({preventScroll:true});
    trigger.current?.scrollIntoView({block:'nearest'});
    if (styles[index] !== profile) onChange(styles[index]);
  }
  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    let next = cursor ?? selected;
    switch (event.key) {
      case 'ArrowDown': if (open) next = Math.min(next + 1, styles.length - 1); break;
      case 'ArrowUp': if (open) next = Math.max(next - 1, 0); break;
      case 'Home': next = 0; break;
      case 'End': next = styles.length - 1; break;
      case 'Escape':
        if (!open) return;
        event.preventDefault();
        event.stopPropagation();
        setCursor(null);
        return;
      case 'Tab': setCursor(null); return;
      case 'Enter': case ' ':
        event.preventDefault();
        if (open) choose(next);
        else setCursor(selected);
        return;
      default:
        if (event.key.length !== 1 || event.altKey || event.metaKey || event.ctrlKey) return;
        const match = [...styles.slice(next+1),...styles.slice(0,next+1)].find(
          key => LTS_ROUTE_PROFILES[key].label.toLowerCase().startsWith(event.key.toLowerCase()));
        if (!match) return;
        next = styles.indexOf(match);
    }
    event.preventDefault();
    setCursor(next);
  }

  return <div ref={root} className="ride-style" data-open={open}>
    <div className="ride-style-row">
      <span id={id+'label'}>Ride style</span>
      <button ref={trigger} type="button" role="combobox" aria-expanded={open}
        aria-labelledby={id+'label'} aria-controls={open ? id+'list' : undefined}
        aria-activedescendant={open ? id+cursor : undefined}
        onKeyDown={keyDown} onClick={() => setCursor(open ? null : selected)}>
        <Icon key={profile} size={20} aria-hidden="true"/>
        <span>{LTS_ROUTE_PROFILES[profile].label}</span>
        <ChevronDown size={18} aria-hidden="true"/>
      </button>
    </div>
    {open ? <div id={id+'list'} role="listbox" aria-labelledby={id+'label'}>
      {styles.map((key,index) => {
        const Glyph = icons[key];
        return <div key={key} id={id+index} role="option" aria-selected={key===profile}
          data-current={cursor===index} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(index)}>
          <Glyph size={21} aria-hidden="true"/>
          <div><strong>{LTS_ROUTE_PROFILES[key].label}</strong><small>{hints[key]}</small></div>
          {key===profile && <Check size={18} strokeWidth={3} aria-hidden="true"/>}
        </div>;
      })}
    </div> : <p key={profile}>{LTS_ROUTE_PROFILES[profile].description}</p>}
  </div>;
}
