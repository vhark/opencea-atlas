const tours = {
  cooling: {
    name: 'Cooling Map',
    steps: [
      { target: '#zip-search-form', title: 'Locate a ZIP code', text: 'Enter a five-digit ZIP code and choose Locate. Try 80202 for Denver. The map opens the matching ZIP Code Tabulation Area.' },
      { target: '#crop-toggle', title: 'Choose a crop', text: 'Switch between leafy greens and fruiting crops. The cooling screen uses the temperature and humidity limits of the selected crop.' },
      { target: '#layer-select', title: 'Compare cooling strategies', text: 'Use Map layer to view the recommended strategy or see how often evaporative pads meet the selected crop target.' },
      { target: '#detail-inspector', title: 'Read the location details', text: 'Select a county or ZIP to see its assigned surface station, observed cooling hours, and the trend extended to 2035. Use the info buttons to read the definitions.' },
    ],
  },
  biogas: {
    name: 'Biogas Map',
    steps: [
      { target: '#search-input', title: 'Find an area', text: 'Search for a county or a five-digit ZIP code, such as 93274. Use State Scope to narrow the view.' },
      { target: '#layer-select', title: 'Select a feedstock layer', text: 'Start with wet manure from dairy and swine. Open Map Layer to compare all livestock manure, combined organic waste, or potential remaining after existing digesters.' },
      { target: '#agstar-toggle', title: 'Show existing digesters', text: 'Use AgSTAR digesters to show documented facilities. Select a county or ZIP to review the estimated feedstock and energy potential.' },
      { target: '#download-csv', title: 'Download the data', text: 'Use CSV to open data in a spreadsheet. Use GeoJSON to work with map geometry in a GIS application.' },
    ],
  },
  greenhouses: {
    name: 'Greenhouse Atlas',
    steps: [
      { target: '#scope-tabs', title: 'Pick a view', text: 'Start with the national county inventory. Choose Lake County, Ohio, or Lancaster County, Pennsylvania, to see sample building footprints.' },
      { target: '#search-form', title: 'Locate a county', text: 'Search by county or ZIP code to open a location in the county inventory. Select a state to narrow the map.' },
      { target: '#inspector', title: 'Read the county or footprint details', text: 'Select a county for reported protected growing area. In a sample county, select a footprint for aerial imagery and source information. Footprints are candidates under review.' },
    ],
  },
  scenario: {
    name: 'Scenario Modeler',
    steps: [
      { target: '#preset-chips', title: 'Start with a preset', text: 'Choose a preset to load a set of screening criteria. Matching counties stay highlighted on the map.' },
      { target: '#f-cooling', title: 'Set your criteria', text: 'Choose a crop and cooling strategy. Set minimum biogas potential and existing greenhouse area to narrow the results.' },
      { target: '#inspector', title: 'Inspect a county', text: 'Select a county on the map or in the shortlist to compare its climate, biogas potential, and reported greenhouse area.' },
      { target: '#btn-export-csv', title: 'Export the shortlist', text: 'Use Export CSV Shortlist to download all matching counties for further screening.' },
    ],
  },
};

const trigger = document.querySelector('[data-atlas-tour]');
const tour = tours[trigger?.dataset.atlasTour];
if (tour && typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
  setupTour(trigger, tour);
}

function setupTour(trigger, tour) {
  const key = `opencea-tour-v1:${trigger.dataset.atlasTour}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'atlas-tour';
  dialog.setAttribute('aria-label', `${tour.name} tour`);
  dialog.innerHTML = `
    <div role="status" aria-atomic="true">
      <p class="atlas-tour-progress"></p>
      <h2></h2>
      <p class="atlas-tour-text"></p>
    </div>
    <div class="atlas-tour-footer">
      <button type="button" data-tour-skip>Skip tour</button>
      <button type="button" data-tour-back>Back</button>
      <button type="button" data-tour-next autofocus>Next</button>
    </div>`;
  document.body.append(dialog);

  const progress = dialog.querySelector('.atlas-tour-progress');
  const title = dialog.querySelector('h2');
  const description = dialog.querySelector('.atlas-tour-text');
  const back = dialog.querySelector('[data-tour-back]');
  const next = dialog.querySelector('[data-tour-next]');
  const header = trigger.closest('.atlas-site-header');
  let stepIndex = 0;
  let highlighted;
  let startScroll = 0;

  function showStep() {
    const step = tour.steps[stepIndex];
    progress.textContent = `Step ${stepIndex + 1} of ${tour.steps.length}`;
    title.textContent = step.title;
    description.textContent = step.text;
    if (stepIndex === 0 && document.activeElement === back) next.focus();
    back.disabled = stepIndex === 0;
    next.textContent = stepIndex === tour.steps.length - 1 ? 'Done' : 'Next';

    highlighted?.classList.remove('atlas-tour-target');
    highlighted = document.querySelector(step.target);
    if (highlighted?.getClientRects().length) {
      const top = highlighted.getBoundingClientRect().top + window.scrollY;
      highlighted.classList.add('atlas-tour-target');
      window.scrollTo({ top: Math.max(0, top - header.offsetHeight - 16), behavior: 'instant' });
    }
  }

  function start() {
    if (dialog.open) return;
    startScroll = window.scrollY;
    stepIndex = 0;
    dialog.showModal();
    showStep();
    try { localStorage.setItem(key, 'seen'); } catch { /* Manual replay remains available. */ }
  }

  trigger.hidden = false;
  trigger.addEventListener('click', start);
  dialog.querySelector('[data-tour-skip]').addEventListener('click', () => dialog.close());
  back.addEventListener('click', () => {
    stepIndex -= 1;
    showStep();
  });
  next.addEventListener('click', () => {
    if (stepIndex === tour.steps.length - 1) dialog.close();
    else {
      stepIndex += 1;
      showStep();
    }
  });
  dialog.addEventListener('close', () => {
    highlighted?.classList.remove('atlas-tour-target');
    window.scrollTo({ top: startScroll, behavior: 'instant' });
    trigger.focus({ preventScroll: true });
  });

  let firstVisit = false;
  try { firstVisit = localStorage.getItem(key) === null; } catch { /* Offer manual replay only. */ }
  if (firstVisit) start();
}
