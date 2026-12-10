# OpenCEA Atlas

OpenCEA Atlas is a Grownetics project for screening US locations by greenhouse cooling, biogas feedstock, and existing protected agriculture. Use it to shortlist sites for further engineering and field checks.

[Open the Atlas](https://vhark.github.io/opencea-atlas/) · [Read the site guide](https://vhark.github.io/opencea-atlas/docs/)

- Compare evaporative cooling suitability and projected changes. [Cooling Siting Map](https://vhark.github.io/opencea-atlas/evaluator/map/)
- Explore livestock manure, organic waste, and existing digesters. [Biogas Feedstock Map](https://vhark.github.io/opencea-atlas/biogas/)
- Find reported protected production area and inspect sample building footprints. [Greenhouse Atlas](https://vhark.github.io/opencea-atlas/greenhouses/)
- Filter counties across the three datasets and export your shortlist. [Scenario Modeler](https://vhark.github.io/opencea-atlas/scenario/)
- Examine weather and cooling assumptions for a specific location. [Site Evaluator](https://vhark.github.io/opencea-atlas/evaluator/)

Each map and the Scenario Modeler offer a first-visit tour that you can replay from the page.

## Run locally

Clone the published branch and serve it with Python 3. The site runs in the browser without a build step.

```sh
git clone --branch pages-clean-20261210 --single-branch https://github.com/vhark/opencea-atlas.git
cd opencea-atlas
python3 -m http.server 8000 --bind 127.0.0.1
```

[Open the local Atlas](http://127.0.0.1:8000/)

## Help and licensing

Report a bug or suggest a change through the repository. [GitHub Issues](https://github.com/vhark/opencea-atlas/issues)

The viewer code is MIT licensed. Data licensing and attribution vary by layer. [MIT license](LICENSE) · [Data notices](NOTICE)
