import { useEffect, useMemo, useRef, useState } from 'react';
import { createScene } from './scene.js';
import { createSound } from './sound.js';
import { saved, loadLive, cleanest, breathsPerMinute, PLACES, GB, FUELS } from './data.js';

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: 'numeric', minute: '2-digit', hour12: true });
const dayName = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long' });
const longDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true });
const at = (d) => clock.format(d).replace(' ', '\u00a0');

const FUEL_NAMES = { wind: 'Wind', solar: 'Solar', gas: 'Gas', nuclear: 'Nuclear', biomass: 'Biomass', hydro: 'Hydro', imports: 'Imported', coal: 'Coal', other: 'Other' };

const mood = (g) => (g < 60 ? 'is breathing easy' : g < 120 ? 'is breathing steadily' : g < 180 ? 'is a little out of breath' : g < 250 ? 'is wheezing' : 'is choking');
const shade = (g) => (g < 60 ? '#8fd16a' : g < 120 ? '#d9cf5a' : g < 180 ? '#e0a044' : g < 250 ? '#cf6f36' : '#8a4a35');

export default function App() {
  const canvas = useRef(null), scene = useRef(null), panel = useRef(null), foot = useRef(null), sound = useRef(null);
  const [forecast, setForecast] = useState(saved);
  const [step, setStep] = useState(0);
  const [place, setPlace] = useState(GB);
  const [playing, setPlaying] = useState(false);
  const [noisy, setNoisy] = useState(false);
  const [broken, setBroken] = useState(false);
  const still = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  const { steps, live } = forecast;
  const now = steps[Math.min(step, steps.length - 1)];
  const here = now.places[place];
  const best = useMemo(() => cleanest(steps, place), [steps, place]);

  useEffect(() => {
    try {
      scene.current = createScene(canvas.current, { onPick: (r) => setPlace((p) => (r < 0 || r === p ? GB : r)), still });
    } catch (e) { console.error(e); setBroken(true); return undefined; }
    const measure = () => {
      const wide = innerWidth >= 860, p = panel.current.getBoundingClientRect(), f = foot.current.getBoundingClientRect();
      scene.current?.inset(wide
        ? { left: p.right, right: 24, top: 16, bottom: innerHeight - f.top + 10 }
        : { left: 0, right: 0, top: p.bottom, bottom: innerHeight - f.top });
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(panel.current); ro.observe(foot.current);
    addEventListener('resize', measure);
    return () => { ro.disconnect(); removeEventListener('resize', measure); scene.current?.stop(); scene.current = null; };
  }, [still]);

  // Live data, refreshed every half hour like the grid's own forecast.
  useEffect(() => {
    let off = false;
    const pull = () => loadLive().then((f) => { if (!off && f) { setForecast(f); setStep(0); } });
    pull();
    const t = setInterval(pull, 30 * 60e3);
    return () => { off = true; clearInterval(t); };
  }, []);

  useEffect(() => { scene.current?.show(now); }, [now, broken]);
  useEffect(() => { scene.current?.pick(place === GB ? -1 : place); }, [place]);
  useEffect(() => {
    if (!playing) return undefined;
    const t = setInterval(() => setStep((s) => (s + 1) % steps.length), 24000 / steps.length);
    return () => clearInterval(t);
  }, [playing, steps.length]);

  const toggleSound = () => {
    if (sound.current) { sound.current.stop(); sound.current = null; setNoisy(false); return; }
    try { sound.current = createSound(); } catch { return; }
    scene.current?.on('breath', (b, grid) => sound.current?.breathe(b, grid.reduce((a, v) => a + v.x, 0) / 14));
    scene.current?.on('cough', (g) => sound.current?.cough(g));
    setNoisy(true);
  };
  const go = (i) => { setPlaying(false); setStep(i); };

  const name = PLACES[place];
  const mix = FUELS.map((f) => [f, Math.round(here.mix[f] || 0)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const top = Math.max(...steps.map((s) => s.places[place].carbon), 40);
  const target = steps[best.awake] ?? steps[best.any];
  const worst = Math.max(...steps.map((s) => s.places[place].carbon));
  const low = target.places[place].carbon;
  const flat = worst - low < 12;
  const when = target === steps[0] && live ? 'now' : `at ${at(target.time)}${dayName.format(target.time) !== dayName.format(steps[0].time) ? ' tomorrow' : ''}`;

  return (
    <main>
      <canvas ref={canvas} aria-label={`Map of Great Britain. ${name} ${mood(here.carbon)}.`} />
      {broken && <p className="broken">This map needs WebGL, which this browser has turned off. The numbers still work.</p>}

      <section className="panel" ref={panel}>
        <h1>Britain, Breathing</h1>
        <p className="mood" aria-live="polite">{name === 'Great Britain' ? 'Britain' : name} {mood(here.carbon)}</p>
        <p className="carbon"><b>{Math.round(here.carbon)}</b> grams of carbon per kWh<span>{breathsPerMinute(here.carbon)} breaths a minute</span></p>
        <label className="place">
          <span>Tap the map, or pick a place</span>
          <select id="place" value={place} onChange={(e) => setPlace(+e.target.value)}>
            <option value={GB}>All of Great Britain</option>
            {PLACES.slice(0, 14).map((p, i) => <option key={p} value={i}>{p}</option>)}
          </select>
        </label>
        <ul className="mix">
          {mix.slice(0, 5).map(([f, v]) => (
            <li key={f} className={f}><span>{FUEL_NAMES[f]}</span><i><em style={{ width: `${v}%` }} /></i><b>{v}%</b></li>
          ))}
        </ul>
        <p className="key">Wind combs the grass. Sun gilds it. Gas makes it smoke and cough.</p>
      </section>

      <section className="foot" ref={foot}>
        <button className="kettle" onClick={() => go(steps.indexOf(target))}>
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 13h13l2 13H6zM10 13c0-6 9-6 9 0M22 16l6-3M14.500 8V6" /></svg>
          <span>{flat
            ? <>Boil the kettle whenever you like. It stays about this clean all day.</>
            : <>Best time to boil the kettle: <b>{when}</b>. {low < 1 ? 'Almost no carbon at all.' : worst / low >= 1.3 ? `The worst time is ${(worst / low).toFixed(1)} times dirtier.` : ''}</>}</span>
        </button>
        <div className="day">
          <button className="round" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play the next 24 hours'}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{playing ? <path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" /> : <path d="M8 5l11 7-11 7z" />}</svg>
          </button>
          <div className="track">
            <div className="bars" aria-hidden="true">
              {steps.map((s, i) => {
                const g = s.places[place].carbon;
                return <i key={i} className={i === step ? 'on' : ''} style={{ height: `${Math.max(6, (g / top) * 100)}%`, background: shade(g) }} />;
              })}
            </div>
            <input id="time" type="range" min="0" max={steps.length - 1} value={Math.min(step, steps.length - 1)} onChange={(e) => go(+e.target.value)}
              aria-label="Time over the next 24 hours" aria-valuetext={`${dayName.format(now.time)} ${at(now.time)}, ${Math.round(here.carbon)} grams`} />
          </div>
          <button className="round" onClick={toggleSound} aria-pressed={noisy} aria-label={noisy ? 'Turn sound off' : 'Turn sound on'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4z" />{noisy
              ? <path className="line" d="M15 9.500c1.500 1.500 1.500 3.500 0 5M17.500 7c3 3 3 7 0 10" /> : <path className="line" d="M15.500 9.500l5 5M20.500 9.500l-5 5" />}</svg>
          </button>
        </div>
        <p className="time"><b>{dayName.format(now.time)}, {at(now.time)}</b><span>{live ? 'Live forecast' : `Saved forecast from ${longDate.format(saved.steps[0].time)}`}, data from <a href="https://carbonintensity.org.uk/">NESO Carbon Intensity API</a></span></p>
      </section>
    </main>
  );
}
