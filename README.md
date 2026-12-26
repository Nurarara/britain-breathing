# Britain, Breathing

Britain's power grid as a living 3D map. **[Open it](https://nurarara.github.io/britain-breathing/)**

![A 3D map of Great Britain covered in grass, with smoke over the regions burning gas](media/britain.jpg)

- **Wind power** combs the grass.
- **Solar power** turns it gold.
- **Gas** makes a region smoke and cough.
- **Dirty power** scorches the grass brown and makes the island breathe faster.
- **The kettle** tells you the cleanest time to boil it, between 7am and 11pm.

Tap a region, drag through the next 24 hours, or turn the sound on.

## Where the numbers come from

Every colour and movement comes from the [NESO Carbon Intensity API](https://carbonintensity.org.uk/): a half-hourly forecast of carbon and fuel mix for 14 regions. The page asks for a new forecast every 30 minutes. If the API can't be reached, it shows a real forecast saved on 26 December 2026 and says so on the page.

What is artistic choice, not measurement: the breathing rate, how tall the smoke is, the shape of the hills, and where the wind gusts travel.

## How it works

| File | What it does |
| --- | --- |
| `src/data.js` | Gets the forecast, finds the cleanest time, works out where the sun is |
| `src/scene.js` | Draws the island, grass, sea and smoke in WebGL with three.js |
| `src/App.jsx` | The words, bars, slider and buttons, in React |
| `src/sound.js` | Breath, wind and coughs, made in the browser |
| `src/grid.js` | The 14 regions, cut into 4 km cells |
| `src/snapshot.js` | The saved forecast |

## Run it

```
npm install
npm run dev      # work on it
npm run check    # check the map and the saved forecast
npm run build    # writes docs/index.html, which GitHub Pages serves
```

## Known gaps

- Orkney and Shetland are missing, because the source boundary file stops at the north coast of Scotland.
- It needs WebGL. Without it, the numbers still work but the map doesn't.

## Credits

Built by [Rounak Thakur](https://github.com/Nurarara) with Claude. Data and region boundaries from the National Energy System Operator (NESO). Code is under the MIT licence.
