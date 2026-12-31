'use strict';

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const items = new Map(GALLERY_ITEMS.map(item => [item.idx, item]));
const archive = GALLERY_ITEMS.filter(item => item.cat !== 'sheets');
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#' + name + '"/></svg>';
const byId = index => items.get(index);
const titleBase = document.title;
const roles = new Map([
  ['all', {
    title: '3D artist <span>&amp;</span><br> CAD designer',
    text: 'I build mechanical assemblies, model game props and light architectural spaces. Explore the work from wireframe to final render.',
    feature: [[2,2], [18,0], [15,0]],
    picks: [[0,0], [18,0], [15,0]]
  }],
  ['cad', {
    title: 'Mechanical<br> CAD <span>design</span>',
    text: 'I model gear trains and enclosures, then use exploded views and close-ups to show how the parts fit together.',
    feature: [[2,2], [5,2], [50,1]],
    picks: [[2,1], [5,0], [50,1]]
  }],
  ['technical', {
    title: 'Technical<br> <span>3D art</span>',
    text: 'I build real-time props and hard-surface scenes. Compare the wireframes, material passes and finished assets, or inspect a model in 3D.',
    feature: [[15,0], [0,0], [1,1]],
    picks: [[15,2], [0,0], [1,0]]
  }],
  ['archviz', {
    title: 'Architectural<br> <span>visualization</span>',
    text: 'I use light, materials and camera placement to show how a space feels, from a garden at dusk to a sunlit loft.',
    feature: [[18,0], [19,0], [28,0]],
    picks: [[18,2], [19,0], [28,0]]
  }]
]);

const modelSpecs = new Map([
  [2,  ['nema17_cycloidal_reducer', 'Cycloidal reducer', 'Rotate the assembled housing to inspect the blue output hub and bolt pattern.', 2, 'stageCycloidal']],
  [5,  ['nema17_planetary_gearbox', 'Planetary gearbox', 'Rotate the housing to inspect the output shaft, collar and end plates.', 0, 'stageGearbox']],
  [15, ['vintage_mailbox_game_pbr', 'Vintage mailbox', 'The web preview uses 3,950 triangles and three 1K maps for base color, normals and metallic roughness.', 0, 'stageMailbox']],
  [8,  ['aether45_watch_cad', 'Mechanical watch', 'Rotate the case to see the crown, bezel and first links of the bracelet.', 0, 'stageWatch']],
  [41, ['hypercar_v12_exploded', 'V12 concept car', 'Inspect the low canopy and the channels around the wheels. Open the images to see the bodywork separated.', 2, 'stageHypercar']],
  [27, ['cream_cat_unity_rigged', 'Character rig', 'The GLB contains a skin with 26 joints. This web preview shows the character in a static pose.', 0, 'stageCat']]
]);

function setCurrent(links, href) {
  for (const link of links) {
    if (link.getAttribute('href') === href) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
}

function rolePdf(role, card = false) {
  const source = $('.resume-list [data-role="' + role + '"] > a:nth-of-type(' + (card ? 2 : 1) + ')');
  const link = source.cloneNode(true);
  link.className = card ? 'plain' : 'primary';
  link.insertAdjacentHTML('beforeend', icon('out'));
  return link;
}

function workLink(item, view) {
  const link = document.createElement('a');
  link.className = 'work-link';
  link.href = '#project=' + item.idx;
  link.setAttribute('aria-haspopup', 'dialog');
  const isPick = view !== undefined;
  const shot = isPick ? item.views[view] : item.views[0];
  const frame = document.createElement('div');
  frame.className = 'work-image';
  const image = new Image();
  image.alt = shot.label;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.src = isPick ? shot.src : item.thumb;
  frame.append(image);
  if (modelSpecs.has(item.idx)) {
    const badge = document.createElement('span');
    badge.className = 'model-badge';
    badge.innerHTML = icon('box') + '3D';
    badge.title = 'Interactive preview available';
    frame.append(badge);
  }
  const title = document.createElement('h3');
  title.textContent = item.title;
  title.insertAdjacentHTML('beforeend', icon('out'));
  const field = document.createElement('p');
  field.textContent = item.field + (item.views.length > 1 ? '  ·  ' + item.views.length + ' views' : '');
  link.append(frame, title, field);
  return link;
}

let role = 'all';
let feature = 0;
function showFeature(index) {
  const slides = roles.get(role).feature;
  feature = (index + slides.length) % slides.length;
  const [idx, angle] = slides[feature];
  const item = byId(idx);
  const shot = item.views[angle];
  $('#featuredImage').src = shot.src;
  $('#featuredImage').alt = item.title + ', ' + shot.label;
  $('#featuredTitle').textContent = item.title;
  $('#featuredTitle').insertAdjacentHTML('beforeend', icon('out'));
  $('#featuredTitle').href = $('#featuredLink').href = '#project=' + idx;
  $('#featuredCount').textContent = (feature + 1) + ' / ' + slides.length;
  const canInspect = modelSpecs.has(idx);
  const action = document.createElement('a');
  action.className = 'primary';
  action.href = canInspect ? '#model=' + idx : '#project=' + idx;
  action.innerHTML = canInspect ? icon('box') + 'Inspect in 3D' : 'View project' + icon('out');
  const second = document.createElement('a');
  second.className = 'plain';
  if (role === 'all') {
    second.href = '#showreel';
    second.innerHTML = icon('play') + 'Showreel <span>1:00</span>';
  } else {
    second.href = rolePdf(role).getAttribute('href');
    second.target = '_blank';
    second.rel = 'noopener';
    second.innerHTML = 'Résumé PDF' + icon('out');
  }
  $('#heroActions').replaceChildren(action, second);
}

function selectRole(which) {
  role = roles.has(which) ? which : 'all';
  const info = roles.get(role);
  $('#headline').innerHTML = info.title;
  $('#introText').textContent = info.text;
  $('.hero').dataset.role = role;
  $('#featuredGrid').replaceChildren(...info.picks.map(([id, v]) => workLink(byId(id), v)));
  setCurrent($$('.roles a'), '#role=' + role);
  const more = $('#roleMore');
  const paper = role === 'all' ? null : rolePdf(role, true);
  more.href = paper ? paper.getAttribute('href') : '#resumes';
  more.textContent = paper ? 'Project sheet PDF' : 'Résumés by role';
  more.target = paper ? '_blank' : '_self';
  more.rel = 'noopener';
  showFeature(0);
}
$('#prevFeature').onclick = () => showFeature(feature - 1);
$('#nextFeature').onclick = () => showFeature(feature + 1);

function toggleMenu(open) {
  $('#navigation').classList.toggle('is-open', open);
  const button = $('#menuToggle');
  button.setAttribute('aria-expanded', String(open));
  button.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  button.innerHTML = icon(open ? 'close' : 'menu');
}
$('#menuToggle').onclick = () => {
  const open = !$('#navigation').classList.contains('is-open');
  toggleMenu(open);
  if (open) $('#navigation a').focus({preventScroll:true});
};
$('.mast').addEventListener('focusout', event => {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) toggleMenu(false);
});
document.addEventListener('click', e => {
  if ($('#navigation').classList.contains('is-open') && (e.target.closest('a') || !e.target.closest('.mast'))) toggleMenu(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#navigation').classList.contains('is-open')) {
    toggleMenu(false);
    $('#menuToggle').focus();
  }
});


const groups = new Map([
  ['04', [2,5,50,7,8,13,14,12]], ['05', [15,0,27,1,4]],
  ['01', [18,19,28,60,61,35]], ['02', [26,54,43,36,44,37]],
  ['03', [17,9,16,22,33]], ['06', [40,46,8,39,32]],
  ['all', []], ['flagship', []], ['sheets', []]
]);
let activeGroup = '';
let visibleWorks = [];

function filterWorks(value) {
  const key = groups.has(value) ? value : 'all';
  if (activeGroup === key) return;
  activeGroup = key;
  const matches = key === 'all' ? archive : GALLERY_ITEMS.filter(i =>
    key === 'flagship' ? i.flagship : i.cats.includes(key)
  );
  const priority = groups.get(key);
  visibleWorks = [...priority.map(byId).filter(x => matches.includes(x)), ...matches.filter(x => !priority.includes(x.idx))];
  $('#archiveGrid').replaceChildren(...visibleWorks.map(item => workLink(item)));
  setCurrent($$('#filters a'), key === 'all' ? '#portfolio' : '#cat=' + key);
  const views = visibleWorks.reduce((n, work) => n + work.views.length, 0);
  $('#gridCount').textContent = key === 'sheets' ? visibleWorks.length + ' overview sheets' :
    visibleWorks.length + ' portfolio entries · ' + views + ' views';
}

const modal = $('#project');
let context = null;
let currentItem;
let angle;
function caseGroup(item, source) {
  if (source?.closest('#featuredGrid')) return roles.get(role).picks.map(([index]) => byId(index));
  if (source?.closest('.hero-art, #heroActions')) return roles.get(role).feature.map(([index]) => byId(index));
  if (item.cat === 'sheets') return GALLERY_ITEMS.filter(entry => entry.cat === 'sheets');
  if (source?.closest('.lab')) return Array.from(modelSpecs.keys(), byId);
  return visibleWorks.includes(item) ? visibleWorks : archive;
}
function setZoom(expand) {
  $('#caseStage').classList.toggle('zoomed', expand);
  $('#zoom').textContent = expand ? 'Fit' : 'Zoom';
  $('#zoom').setAttribute('aria-pressed', String(expand));
  const stage = $('#caseStage');
  stage.scrollLeft = expand ? (stage.scrollWidth - stage.clientWidth) / 2 : 0;
  stage.scrollTop = expand ? (stage.scrollHeight - stage.clientHeight) / 2 : 0;
}
function showAngle(position) {
  const views = currentItem.views;
  angle = (position + views.length) % views.length;
  const view = views[angle];
  const image = $('#caseImage');
  image.alt = currentItem.title + ' — ' + view.label;
  image.src = view.src;
  $$('#caseViews button').forEach((b,i) => b.setAttribute('aria-pressed', String(i === angle)));
  setZoom(false);
}
function displayCase(item) {
  currentItem = item;
  document.title = item.title + ' — Yu Chen';
  $('#caseTitle').textContent = item.title;
  $('#caseDescription').textContent = item.desc;
  $('#caseField').textContent = item.field;
  $('#caseMeta').textContent = item.meta;
  const at = context.queue.indexOf(item);
  $('#casePosition').textContent = (at + 1) + ' / ' + context.queue.length;
  $('#caseViews').replaceChildren(...(item.views.length === 1 ? [] : item.views.map((shot,i) => {
    const button = document.createElement('button');
    button.textContent = shot.label;
    button.onclick = () => showAngle(i);
    return button;
  })));
  const actions = $('#caseActions');
  actions.replaceChildren();
  if (modelSpecs.has(item.idx)) {
    const inspect = document.createElement('a');
    inspect.className = 'primary';
    inspect.href = '#model=' + item.idx;
    inspect.innerHTML = icon('box') + 'Inspect in 3D';
    actions.append(inspect);
  }
  const categoryRole = ({'01':'archviz','02':'archviz','03':'technical','04':'cad','05':'technical','06':'cad'})[item.cat];
  const cv = context.role || ({1:'technical',46:'decks'})[item.idx] || categoryRole;
  if (cv) {
    const pdf = rolePdf(cv);
    pdf.className = 'inline-link';
    const field = {cad:'CAD',technical:'Technical art',archviz:'Architecture',decks:'Pitch deck'}[cv];
    pdf.innerHTML = field + ' résumé' + icon('out');
    actions.append(pdf);
  }
  showAngle(0);
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function enterCase(item, source) {
  if (!context) {
    const saved = !source && history.state?.fromGallery;
    if (saved && roles.has(saved.pageRole) && groups.has(saved.filter)) {
      if (role !== saved.pageRole) selectRole(saved.pageRole);
      if (feature !== saved.slide) showFeature(saved.slide);
      filterWorks(saved.filter);
      const container = document.getElementById(saved.region);
      source = container?.matches('a') ? container : Array.from(container?.querySelectorAll('a') || [])
        .find(link => link.hash === saved.sourceHash);
      context = {queue:saved.ids.map(byId).filter(Boolean), source, y:saved.y, url:saved.url, role:saved.role};
    } else {
      const retainRole = role !== 'all' && source?.closest('#featuredGrid,.hero-art,#heroActions');
      context = {queue:caseGroup(item,source), source, y:window.scrollY, url:source ? location.href : null, role:retainRole ? role : null};
      if (source) {
        const region = source.closest('#archiveGrid,#featuredGrid,#featuredLink,#featuredTitle,#heroActions,#modelImages,#portfolio');
        const state = {region:region?.id, sourceHash:source.hash, pageRole:role, slide:feature,
          filter:activeGroup, y:context.y, url:context.url, ids:context.queue.map(x => x.idx), role:context.role};
        history.pushState({fromGallery:state}, '', '#project=' + item.idx);
      }
    }
  }
  if (!context.queue.includes(item)) context.queue = caseGroup(item, null);
  displayCase(item);
}
function stepCase(delta) {
  const {queue} = context;
  const pos = (queue.indexOf(currentItem) + delta + queue.length) % queue.length;
  history.replaceState(history.state, '', '#project=' + queue[pos].idx);
  displayCase(queue[pos]);
}
function leaveCase() {
  const origin = context;
  modal.close();
  context = null;
  currentItem = null;
  document.title = titleBase;
  if (origin?.url && location.href === origin.url) {
    origin.source?.focus({preventScroll:true});
    window.scrollTo(0, origin.y);
    return true;
  }
  return false;
}
function closeCase() {
  if (context?.url && history.state?.fromGallery) {
    history.back();
  } else {
    history.replaceState(null, '', '#portfolio');
    leaveCase();
    filterWorks('all');
    $('#portfolio').scrollIntoView();
    $('#filters a[aria-current]').focus({preventScroll:true});
  }
}
$('#prevCase').onclick = () => stepCase(-1);
$('#nextCase').onclick = () => stepCase(1);
$('#closeCase').onclick = closeCase;
modal.addEventListener('cancel', e => { e.preventDefault(); closeCase(); });
modal.addEventListener('click', e => { if (e.target === modal) closeCase(); });
modal.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target === $('#caseStage') && e.target.classList.contains('zoomed')) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    if (e.target.closest('#caseViews')) {
      showAngle(angle + delta);
      $$('#caseViews button')[angle].focus();
    } else {
      stepCase(delta);
      $('#closeCase').focus({preventScroll:true});
    }
    e.preventDefault();
  } else if (/^[1-9]$/.test(e.key) && Number(e.key) <= currentItem.views.length) {
    showAngle(Number(e.key) - 1);
  }
});
$('#caseStage').onclick = $('#zoom').onclick = () => setZoom(!$('#caseStage').classList.contains('zoomed'));
$('#caseStage').onkeydown = e => {
  if (['Enter',' '].includes(e.key)) {e.preventDefault(); $('#zoom').click();}
};

function openPractice(id) {
  $$('.practice article').forEach(el => {el.hidden = el.id !== id;});
  setCurrent($$('.practice-nav a'), '#' + id);
}
$$('.practice article').forEach(el => {
  const pdf = rolePdf(el.dataset.cv);
  pdf.className = 'inline-link';
  el.querySelector('.actions').prepend(pdf);
});
openPractice('web-automation');


// The original site uses model-viewer 3.5.0. Keep the glTF Draco decoder on the same origin.
window.ModelViewerElement = {dracoDecoderLocation: new URL('assets/draco/',document.baseURI).href};
let engine;
let retries = 0;
function ensureEngine() {
  if (customElements.get('model-viewer')) return Promise.resolve();
  if (engine) return engine;
  engine = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = 'assets/model-viewer-3.5.0.min.js' + (retries ? '?attempt=' + retries : '');
    const timeout = setTimeout(fail, 18000);
    function fail() {
      clearTimeout(timeout);
      engine = null;
      script.remove();
      retries++;
      reject(new Error('3D viewer unavailable'));
    }
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timeout);
      if (!customElements.get('model-viewer')) return fail();
      resolve();
    };
    document.head.appendChild(script);
  });
  return engine;
}
const stage = $('#stage');
const poster = $('#poster');
const loadButton = $('#loadModel');
const rotate = $('#rotate');
const reset = $('#reset');
const explode = $('#explode');
const partViews = new Set([2,5]);
const defaultOrbits = new Map([[2,'32deg 60deg 106%'],[5,'30deg 59deg 104%'],[41,'145deg 68deg 84%'],[15,'25deg 78deg 104%'],[8,'40deg 57deg 105%'],[27,'15deg 78deg 105%']]);
let previewId = 2;
let spread = false;
function viewOrbit() {
  return spread ? '32deg 69deg 112%' : defaultOrbits.get(previewId);
}
let loadId = 0;
const failedModels = new Map();
let timer;
function showModelInfo(idx) {
  previewId = idx;
  const item = byId(idx);
  const [,,description,angle] = modelSpecs.get(idx);
  poster.src = item.views[angle].src;
  poster.alt = item.title + ', ' + item.views[angle].label;
  $('#modelTitle').textContent = item.title;
  $('#modelDetail').textContent = spread ?
    (idx === 2 ? 'The gold disc sits between the pin ring and the output hub. ' : 'The sun gear and planet gears stay together as the housing opens. ') +
    'Parts are grouped for display.' : description;
  $('#modelImages').href = '#project=' + idx;
  setCurrent($$('#modelRail a'), '#model=' + idx);
}
function setModelStatus(status, message = '') {
  stage.classList.toggle('ready',status === 'ready');
  stage.dataset.status = status;
  stage.setAttribute('aria-busy',String(status === 'loading'));
  rotate.hidden = reset.hidden = status !== 'ready';
  explode.hidden = status !== 'ready' || !partViews.has(previewId);
  explode.textContent = spread ? 'Assemble' : 'Explode';
  explode.setAttribute('aria-pressed',String(spread));
  rotate.textContent = 'Spin';
  rotate.setAttribute('aria-pressed','false');
  $('#viewerMessage').textContent = message;
  loadButton.disabled = status === 'loading';
  loadButton.querySelector('span').textContent = ({loading:'Loading 3D…', failed:'Retry 3D'})[status] || 'Load 3D model';
}
async function loadPreview(idx, separated = partViews.has(idx)) {
  spread = separated && partViews.has(idx);
  const token = ++loadId;
  const file = 'models/' + modelSpecs.get(idx)[0] + (spread ? '_exploded' : '') + '.glb';
  const attempts = failedModels.get(file) || 0;
  clearTimeout(timer);
  stage.querySelector('model-viewer')?.remove();
  showModelInfo(idx);
  setModelStatus('loading');
  const fail = () => {
    if (token !== loadId) return;
    ++loadId;
    if (stage.querySelector('model-viewer')) failedModels.set(file, attempts + 1);
    clearTimeout(timer);
    stage.querySelector('model-viewer')?.remove();
    setModelStatus('failed','3D could not load. Retry or choose View images below.');
  };
  try {
    await ensureEngine();
    if (token !== loadId) return;
    const mv = document.createElement('model-viewer');
    mv.setAttribute('alt', byId(idx).title + '. Drag to orbit, scroll to zoom.');
    mv.setAttribute('camera-controls','');
    mv.setAttribute('max-camera-orbit','auto auto 175%');
    mv.setAttribute('camera-orbit',viewOrbit());
    mv.setAttribute('loading','eager');
    mv.setAttribute('interaction-prompt','none');
    mv.setAttribute('exposure','1.1');
    mv.setAttribute('shadow-intensity','0.9');
    mv.addEventListener('error',fail,{once:true});
    mv.addEventListener('load',() => {
      if (token !== loadId) return;
      clearTimeout(timer);
      setModelStatus('ready');
      if (document.activeElement === loadButton) mv.focus({preventScroll:true});
    },{once:true});
    timer = setTimeout(fail, 25000);
    // A failed URL can remain in the viewer's resource cache. Only vary it after failure.
    mv.setAttribute('src', file + (attempts ? '?retry=' + attempts : ''));
    stage.appendChild(mv);
  } catch {
    fail();
  }
}
for (const [idx,[,name]] of modelSpecs) {
  const link = document.createElement('a');
  link.href = '#model=' + idx;
  const thumb = new Image();
  thumb.className = 'model-thumb';
  thumb.loading = 'lazy';
  thumb.alt = '';
  thumb.src = byId(idx).thumb;
  link.append(thumb, document.createTextNode(name));
  link.insertAdjacentHTML('beforeend',icon('box'));
  $('#modelRail').appendChild(link);
}
showModelInfo(previewId);
loadButton.onclick = () => loadPreview(previewId, stage.dataset.status === 'failed' ? spread : partViews.has(previewId));
explode.onclick = () => loadPreview(previewId,!spread);
rotate.onclick = () => {
  const mv = stage.querySelector('model-viewer');
  if (!mv) return;
  const spinning = mv.toggleAttribute('auto-rotate');
  rotate.setAttribute('aria-pressed',String(spinning));
  rotate.textContent = spinning ? 'Stop spin' : 'Spin';
};
reset.onclick = () => {
  const mv = stage.querySelector('model-viewer');
  if (!mv) return;
  if (mv.hasAttribute('auto-rotate')) rotate.click();
  mv.cameraOrbit = viewOrbit();
  mv.cameraTarget = 'auto auto auto';
  mv.fieldOfView = 'auto';
  if (typeof mv.resetTurntableRotation === 'function') mv.resetTurntableRotation(0);
};


const comparisons = [
  ['Planetary gearbox', 'Clay', 'Metal', 'v7_gearbox_clay_exploded', 'v7_gearbox_pbr_exploded'],
  ['Vintage mailbox', 'Wireframe', 'Weathered paint', '39_mailbox_wire', '38_mailbox_pbr'],
  ['Concept hypercar', 'Clay', 'Chrome', 'v8_ba_tomahawk_clay', 'v8_ba_tomahawk_pbr'],
  ['Character rig', 'Skeleton', 'Fur', 'v8_ba_cat_xray', 'v8_ba_cat_pbr']
];
for (const [name, left, right, a, b] of comparisons) {
  const figure = document.createElement('figure');
  const frame = document.createElement('div');
  frame.className = 'split';
  [a,b].forEach((file,i) => {
    const image = new Image();
    image.src = 'thumbs_webp/hd/' + file + '.webp';
    image.alt = name + ' — ' + (i ? right : left);
    image.loading = 'lazy';
    image.decoding = 'async';
    frame.append(image);
  });
  frame.insertAdjacentHTML('beforeend', '<span class="divider">' + icon('compare') + '</span>');
  const input = document.createElement('input');
  input.type = 'range';
  input.min = 0;
  input.max = 100;
  input.value = 50;
  input.setAttribute('aria-label', name + '. Compare ' + left + ' and ' + right);
  input.oninput = () => {
    frame.style.setProperty('--split',input.value + '%');
    input.setAttribute('aria-valuetext',input.value + '% ' + left + ', ' + (100 - input.value) + '% ' + right);
  };
  input.oninput();
  frame.append(input);
  figure.append(frame);
  figure.insertAdjacentHTML('beforeend','<figcaption><h3>' + name + '</h3><span>' + left + ' / ' + right + '</span></figcaption>');
  $('#comparisons').append(figure);
}
const reel = $('#demoReelVideo');
const chapters = $$('#chapters button');
function markChapter() {
  const current = chapters.filter(b => Number(b.dataset.time) <= reel.currentTime + 0.01).pop();
  chapters.forEach(b => {
    if (b === current) b.setAttribute('aria-current','true');
    else b.removeAttribute('aria-current');
  });
}
chapters.forEach(b => {
  b.type = 'button';
  b.onclick = async () => {
    $('#reelStatus').textContent = '';
    reel.currentTime = Number(b.dataset.time);
    try {
      await reel.play();
      markChapter();
    } catch (error) {
      if (error.name !== 'AbortError') $('#reelStatus').textContent = 'Use the play button on the video to start this chapter.';
    }
  };
});
reel.addEventListener('timeupdate',markChapter);
markChapter();

async function copyText(text, button, defaultLabel) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
    clearTimeout(button.noticeTimer);
    button.noticeTimer = setTimeout(() => {button.textContent = defaultLabel;},2300);
  } catch {
    window.prompt('Copy this text', text);
  }
}
$('#copyProject').onclick = e => copyText(location.href, e.currentTarget, 'Copy link');
$('#copyEmail').onclick = e => copyText($('.email').href.slice(7).split('?')[0], e.currentTarget, 'Copy email');
$('#copyBrief').onclick = e => copyText('Project or role:\nDeliverables, dimensions and formats:\nTimeline and reference links:', e.currentTarget, 'Copy brief template');

document.addEventListener('contextmenu', e => {
  if (e.target.closest('img, video, model-viewer')) e.preventDefault();
});
document.addEventListener('dragstart', e => {
  if (e.target.closest('img, video, model-viewer')) e.preventDefault();
});


function route() {
  const hash = location.hash.toLowerCase();
  const project = /^#project=(\d+)$/.exec(hash);
  if (project && items.has(Number(project[1]))) {
    enterCase(byId(Number(project[1])), null);
    return;
  }
  if (modal.open && leaveCase()) return;
  let target;
  if (hash.startsWith('#role=') || !hash || hash === '#top') {
    selectRole(hash.slice(6));
    window.scrollTo(0,0);
    return;
  }
  if (hash.startsWith('#cat=') || hash === '#portfolio') {
    filterWorks(hash.slice(5));
    target = $('#portfolio');
  } else if ($$('.practice article').some(a => '#' + a.id === hash) || hash.startsWith('#panel-')) {
    const id = hash.replace(/^#(panel-)?/,'');
    if ($$('.practice article').some(a => a.id === id)) openPractice(id);
    target = $('#cross-practice');
  } else if (hash.startsWith('#model=') || hash === '#live3d' || hash === '#live-3d' || hash.startsWith('#stage')) {
    const entry = [...modelSpecs].find(([,v]) => '#' + v[4].toLowerCase() === hash);
    const idx = entry ? entry[0] : Number(hash.slice(7));
    if (modelSpecs.has(idx)) loadPreview(idx);
    target = $('#live-3d');
  } else {
    target = document.getElementById(hash.slice(1));
  }
  if (target) target.scrollIntoView({block:'start'});
}
document.addEventListener('click', e => {
  const link = e.target.closest('a[href^="#"]');
  if (!link || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const match = /^#project=(\d+)$/.exec(link.hash);
  if (match && items.has(Number(match[1]))) {
    e.preventDefault();
    enterCase(byId(Number(match[1])), link);
  } else if (link.hash === location.hash) {
    e.preventDefault();
    route();
  }
});
window.addEventListener('hashchange', route);
filterWorks('all');
selectRole('all');
route();
