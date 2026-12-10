# US Greenhouse Cooling Siting Map: design note

## What this is

This product is a national climate screening map for US greenhouse cooling strategies across 2020 Census ZIP Code Tabulation Areas (ZCTA5). It provides two complementary public-domain weather bases that both run the Site Evaluator's unmodified psychrometric weather classifier (`src/physics.js::classifyWeather`) over ten calendar years (2016 to 2025) with Ordinary Least Squares (OLS) linear extrapolation to 2035:

1. **Ground-level surface stations (default): NOAA NCEI GHCNh (`1,805` US + PR airport ASOS/AWOS stations).** Uses real 2 m instrument observations (`FM15` routine METAR reports), surveyed ground elevations, measured station barometric pressure (with exact altimeter + elevation fallback), and NOAA quality-control flag filtering. Solves the ~55 km model-terrain bias of gridded reanalysis in mountains, coastal marine layers, and irrigated valleys (for example, Denver `KDEN` sits at `1,647 m` ground elevation rather than MERRA-2's `2,095 m` cell).
2. **Gridded reanalysis (comparison toggle): NASA POWER MERRA-2 (`2,795` native 0.5 degree by 0.625 degree cells).** Provides continuous national spatial coverage for remote rural or mountain sites far (`> 50 km`) from any qualifying airport weather station.

It is a site screening tool, not engineering equipment sizing, not a calibrated greenhouse simulation, and not a global climate model. Every ZCTA displays both its nearest ground station (with distance km, elevation m, completeness %, and a `> 50 km` warning when sparse) and a side-by-side comparison against its MERRA-2 grid cell. Deep links launch the Site Evaluator directly on the selected ZIP and matching provider (`?zip=XXXXX&provider=iem&station=XXX` for ground stations; `?zip=XXXXX&provider=nasa` for NASA POWER).

## Why NOAA NCEI GHCNh instead of Visual Crossing

Visual Crossing is supported inside the interactive Site Evaluator for personal keyed runs, but cannot power an open-source national siting map:

- **No stored key:** Visual Crossing API keys are kept strictly in browser `localStorage` and redacted from exports (`src/weather.js::redactSecrets`).
- **Redistribution prohibited:** Visual Crossing Terms of Service forbid public redistribution of raw or derived datasets (`src/providers.js:70,82`).
- **Metered cost:** 10 years of hourly data across ~2,000 US locations totals ~175 million metered records (free tier is 1,000 records/day; pay-as-you-go exceeds $17,500).
- **Derived pressure and undocumented fill:** Visual Crossing returns sea-level pressure reduced via external elevation and blends unattributed model output where stations drop out.

NOAA NCEI GHCNh is the active public-domain US surface station archive (successor to legacy ISD, updated daily through 2026) that commercial weather aggregators ingest for US airport observations, while providing direct measured `station_level_pressure`, surveyed elevation, and per-value quality flags with zero API keys and zero licensing restrictions.

## Data sources and licences

All sources are public US government or open-licensed datasets requiring no account, no API key, and no spend.

| Dataset | Publisher | Direct source | Vintage | Licence |
|---|---|---|---|---|
| GHCNh hourly surface station Parquet archive, station list, and inventory | NOAA NCEI | `https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly` | 2016-01-01 to 2025-12-31 UTC (plus 2006-2015 for 12 benchmark stations) | Public domain (17 U.S.C. 105) |
| MERRA-2 hourly surface meteorology (`T2M`, `RH2M`, `PS`) | NASA POWER / NASA GMAO (AWS Open Data) | `https://nasa-power.s3.us-west-2.amazonaws.com/merra2/temporal/power_merra2_hourly_temporal_utc.zarr` | 2016-01-01 to 2025-12-31 UTC (10 complete years, 87,672 hours; 2006-2015 for hindcast) | Public domain (US government work, NASA POWER open data attribution) |
| ZCTA5 cartographic boundaries | US Census Bureau | `https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_us_zcta520_500k.zip` | 2020 Census (33,774 built ZCTAs across 50 states + DC + PR; 17 non-state territory ZCTAs excluded) | Public domain (17 U.S.C. 105) |
| County and state cartographic boundaries | US Census Bureau | `https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_us_county_500k.zip` | 2020 Census (3,221 US + PR counties matching `tab20` FIPS including Connecticut's 8 counties) | Public domain (17 U.S.C. 105) |
| ZCTA5 to county relationship file | US Census Bureau | `https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt` | 2020 Census | Public domain (17 U.S.C. 105) |
| US ZIP coordinates and IANA time zones | Bundled in `psychrometric-calc` (`data/us-zips.json`, `data/us-zip-timezones.json`) | GeoNames US postal codes + derived timezone runs | Retrieved 2026-09-11 | CC BY 4.0 (attributed in `NOTICE`) |

## Method

### 1. Ground-station ingestion, QC filtering, and moisture authority

Python (`scripts/fetch-siting-ghcnh.py`) reads candidate US + PR ICAO ASOS/AWOS stations from NOAA's GHCNh Parquet archive (`2016..2025`) with vectorized PyArrow/NumPy filtering:

- **Report type:** strictly `FM15` routine aviation METAR reports (matching `src/weather.js::fetchNcei`), avoiding synoptic (`FM12`) double-counting and storm-biased special reports (`FM16`).
- **Hour snapping:** nearest observation within `+/- 30 minutes` of each UTC hour start; exact ties choose the earlier observation (matching `src/weather.js:346-352`).
- **Quality control (NOAA `ghcnh_DOCUMENTATION.pdf` Table 3 + physical bounds):** rejects legacy suspect/erroneous flags (`2, 3, 6, 7`), rejects source-specific `5 = Removed` on sources `220..223, 347, 348`, rejects all 21 post-integration lowercase QA failure flags (`a..z`), and rejects unflagged AWOS spikes exceeding Earth's recorded surface maxima (`T > 57.0 C` or `Td > 35.0 C`; 557 spike hours sanitized). Stations with `>= 80` hours (`> 0.1%`) above `32.0 C` dew point are excluded as stuck hygrometers (`KLRJ` Le Mars IA, `KM40` Monroe MS), and `USW00023012` (`KLRY`, closed Denver Lowry AFB merged by NOAA with active Harrisonville, MO `KLRY` METARs) is excluded as a metadata collision. Rejected or missing values stay `NaN`; no weather is ever fabricated.
- **Pressure hierarchy (matching `src/weather.js:362-369`):** direct observed `station_level_pressure` (Pa) when QC-valid; fallback to `altimeter` inverted with surveyed station `ELEVATION` when direct pressure is absent; missing stays missing.
- **Moisture authority:** US NOAA/NWS/FAA Federal Meteorological Handbook No. 1 (FMH-1) specifies that ASOS/METAR dew point temperature is calculated with respect to liquid water at all temperatures (`GHCNH_MOISTURE = { authoritative: 'dewPointC', rhReference: 'water', dewPointReference: 'water' }`). Using `dewPointReference: 'water'` preserves hot dry desert/mountain summer hours where ambient dew point dips below 0 C.
- **Completeness gate:** a calendar year qualifies only if it has `>= 85%` valid complete psychrometric hours AND `>= 50%` valid hours in every calendar month (preventing summer outage bias). Stations qualify if they have `>= 8` complete calendar years out of 10 (`1,805` qualifying stations; median ZCTA distance `20.6 km`, `91.0%` of US ZCTAs within `50 km`, `98.2%` within `75 km`). Incomplete station years remain visible in the sparkline as hollow markers and are excluded from medians and OLS trends.

### 2. Single physical engine (no duplicate physics)

Node.js (`scripts/build-siting-ghcnh.mjs` and `scripts/build-siting-map.mjs`) runs the evaluator's own unmodified `src/physics.js::classifyWeather` and `src/config.js::makeScenario` across 20 worker threads. `map/data/manifest.json` pins `MODEL_VERSION` and the SHA-256 digests of `src/physics.js`, `src/config.js`, and `src/siting-map.js`.

Two unmodified crop presets from `src/config.js` are evaluated for every station and grid cell:

1. **Cool leafy greens (`makeScenario('greenhouse', 'bench', 'lettuce')`):** 22 C day / 18 C night (+/- 2 C tolerance, cooling triggers 24 C day / 20 C night), VPD 0.6 to 1.0 kPa, max dew point 19 C, 06:00 to 22:00 local photoperiod, pad effectiveness 0.80, pad cooling margin 2.8 C.
2. **Warm fruiting crop (`makeScenario('greenhouse', 'bench', 'tomato')`):** 26 C day / 20 C night (+/- 2 C tolerance, cooling triggers 28 C day / 22 C night), VPD 0.8 to 1.4 kPa, max dew point 20 C (supply-air ceiling matching the 20 C night floor to prevent morning fruit condensation while retaining ~1.5 C / 1.45 g/kg latent transpiration pickup headroom below the 21.5 C daytime 0.8 kPa VPD limit; sensitivity at `21.5 C` is measured and published in `map/data/validation.json`).

### 3. Siting strategy classification (strict ordered total partition)

Given median annual counts `(CD, PE, PM, PI, TF, MF)` with `padEffShare = PE / (PE + PM + PI)`, `padUsableShare = (PE + PM) / (PE + PM + PI)`, and `piShare = PI / (PE + PM + PI)`, `src/siting-map.js::classifySitingProfile` partitions all sites in strict top-to-bottom order (no gaps, no overlaps):

| Precedence | Class ID | Label | Condition | Typical greenhouse cooling fit |
|---:|---|---|---|---|
| 1 | `passive_vent_heating` | Passive vent + heating | `CD < 300` | Vented greenhouse with thermal curtains, heating, dehumidification (marine), or lighting (high latitude); evaporative pads rarely needed |
| 2 | `pad_vent_strong` | Pad-and-fan strong fit | `padEffShare >= 0.70` and `piShare < 0.15` | Gutter-connected vented greenhouse with evaporative pad-and-fan cooling |
| 3 | `closed_mechanical` | Closed / mechanical cooling | `PI >= 1500` and `padEffShare < 0.25` | Tightly sealed semi-closed greenhouse or insulated indoor facility with mechanical cooling (chiller/DX) and dedicated dehumidification |
| 4 | `pad_vent_shade_fog` | Pad-and-fan + shade / fog | `padUsableShare >= 0.45` or `padEffShare >= 0.40` | Pad-and-fan primary cooling paired with shade curtains, high-pressure fog, or peak mechanical assist for midday heat or monsoon spikes |
| 5 | `hybrid_semi_closed` | Semi-closed / hybrid | All remaining sites (`CD >= 300`) | Semi-closed positive-pressure greenhouse or vented greenhouse with mechanical cooling and condensing dehumidification during humid summer months |

### 4. Forward trend extrapolation (2016-2025 to 2035) and hindcast plausibility check

For each station (`n = 8..10` qualifying years, exact Student-t critical value for `df = n - 2`) and each MERRA-2 grid cell (`n = 10`, `df = 8`, `t_90 = 1.8595`), OLS linear regression fits annual `PE`, `PM`, `PI`, `TF`, `MF`, `CDH`, and `highWetBulbHours` and extrapolates to 2035 with both a 90% mean-trend confidence band and a 90% single-year prediction interval.

Sites are **trend-flagged (`classShift2035`)** when `classifySitingProfile(ols_last)` differs from `classifySitingProfile(ols_2035)` AND the single-series 90% CI on either the `PI` slope or `CDH` slope excludes zero (without multi-site multiplicity adjustment). All outputs label this plainly as a **linear trend extrapolation, not a climate model**.

## Resolution, ZCTA join, and evaluator deep link

- Each of the **33,774** built 2020 Census ZCTA5 polygons (50 states + DC + PR) uses the ZIP coordinates in `data/us-zips.json` when present (matching the Site Evaluator's own lookup), falling back to polygon centroid when absent, and stores both its nearest qualifying NOAA GHCNh ground station (`stationId`, `stationDistKm`) and its nearest MERRA-2 grid cell (`gridId`, `gridDistKm`).
- National overview renders all **3,221 US + PR counties** shaded by their nearest qualifying ground station with all **1,805 station pins** overlaid in Ground Stations mode, or all **2,795 native MERRA-2 cells** in Gridded Reanalysis mode.
- State drill-down renders simplified 2020 Census ZCTA5 polygons per state (`map/data/states/<ST>.geojson`) with ground station pins and a selected-ZIP-to-station connector line.
- `src/app.js` parses `?zip=XXXXX&provider=<id>&station=<id>` so any ZCTA opens directly in the Site Evaluator with matching coordinates and station/provider.

## Output format and static viewer

- Zero runtime dependencies, zero build step, zero CDN scripts, served statically via `python3 -m http.server` or static hosting (`CONTRIBUTING.md` rule 1).
- Viewer at `map/index.html`, `map/map.js`, `map/map.css`, styled in Grownetics Instrument mode (with explicit Archive light toggle) and monochrome Grownetics wordmark.
- Committed artifacts under `map/data/`: `manifest.json`, `stations-national.json` (1,805 NOAA GHCNh ground stations), `us-counties.geojson` (3,221 simplified US + PR counties), `grid-national.json` (2,795 MERRA-2 cells), `us-states.geojson`, `zcta-index.json` (33,774 ZCTAs), `validation.json`, and 52 `states/<ST>.geojson` files.
