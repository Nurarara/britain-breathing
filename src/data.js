import { SAVED, SAVED_FROM } from './snapshot.js';

export const FUELS = ['wind', 'solar', 'gas', 'nuclear', 'biomass', 'hydro', 'imports', 'coal', 'other'];
export const PLACES = [
  'North Scotland', 'South Scotland', 'North West England', 'North East England', 'Yorkshire',
  'North Wales and Merseyside', 'South Wales', 'West Midlands', 'East Midlands', 'East England',
  'South West England', 'South England', 'London', 'South East England', 'Great Britain',
];
export const GB = 14;
const IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 18];
const API = 'https://api.carbonintensity.org.uk';

// A forecast is a list of steps: { time: Date, places: [{ carbon, mix: { wind: 68, ... } }] }

function savedForecast() {
  const start = Date.parse(SAVED_FROM);
  const steps = SAVED.split('|').map((block, hour) => ({
    time: new Date(start + hour * 3600e3),
    places: IDS.map((_, p) => {
      const n = (k) => parseInt(block.substr(p * 20 + k * 2, 2), 36);
      return { carbon: n(0), mix: Object.fromEntries(FUELS.map((f, i) => [f, n(i + 1)])) };
    }),
  }));
  return { live: false, steps };
}

async function liveForecast() {
  const now = new Date();
  now.setUTCMinutes(now.getUTCMinutes() < 30 ? 0 : 30, 0, 0);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 9000);
  const url = `${API}/regional/intensity/${now.toISOString().slice(0, 16)}Z/fw24h`;
  const { data } = await (await fetch(url, { signal: stop.signal })).json();
  clearTimeout(timer);
  const steps = data
    .filter((s) => Date.parse(s.to) > Date.now())
    .map((s) => ({
      time: new Date(s.from),
      places: IDS.map((id) => {
        const r = s.regions.find((x) => x.regionid === id);
        return {
          carbon: r.intensity.forecast,
          mix: Object.fromEntries(r.generationmix.map((g) => [g.fuel, g.perc])),
        };
      }),
    }));
  if (steps.length < 10) throw new Error('Short forecast');
  return { live: true, steps };
}

export const saved = savedForecast();
export const loadLive = () => liveForecast().catch(() => null);

// Cleanest step for one place, any time and between 7am and 11pm.
const london = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: 'numeric', hourCycle: 'h23' });
export function cleanest(steps, place) {
  const pick = (ok) => steps.reduce((best, s, i) => {
    if (!ok(s)) return best;
    return best < 0 || s.places[place].carbon < steps[best].places[place].carbon ? i : best;
  }, -1);
  return { any: pick(() => true), awake: pick((s) => { const h = +london.format(s.time); return h >= 7 && h < 23; }) };
}

// Height of the sun over the middle of Britain, as a sine: 1 overhead, 0 on the horizon.
export function sun(date) {
  const day = (date - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5;
  const decl = -0.4093 * Math.cos((2 * Math.PI * (day + 10)) / 365);
  const lat = (54 * Math.PI) / 180;
  const hourAngle = ((date.getUTCHours() + date.getUTCMinutes() / 60 - 12) * 15 - 2.5) * (Math.PI / 180);
  return {
    height: Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle),
    east: -Math.sin(hourAngle),
  };
}

export const breathsPerMinute = (carbon) => Math.round(7 + Math.min(carbon, 400) * 0.055);
