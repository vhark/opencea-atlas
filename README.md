# OpenCEA Atlas

[Open the atlas](https://vhark.github.io/opencea-atlas/) to screen US locations for greenhouse cooling, biogas feedstock and protected agriculture. The Scenario Modeler compares county-level layers. The Site Evaluator supports location-specific weather analysis.

Cooling siting and scenario results use 2016–2025 NOAA GHCNh surface station observations. Each county and ZIP Code Tabulation Area references a station. The validation table includes a historical NASA gridded comparison.

The greenhouse footprint layer is under development. Lake County, Ohio and Lancaster County, Pennsylvania each have 40 sample candidates with aerial imagery. Dot color identifies footprint area. Source matches can include adjoining buildings. The structure classifier is untrained.

Serve this directory with `python3 -m http.server 8000` and open `http://localhost:8000/`. GitHub Pages serves the same files from the main branch.

Viewer code is MIT licensed. See [NOTICE](NOTICE), [evaluator sources](evaluator/NOTICE) and [biogas sources](biogas/NOTICE). Footprints and derived rollups are distributed separately under ODbL 1.0. Map data © OpenStreetMap contributors and Overture Maps Foundation. Aerial imagery is from USDA NAIP.
