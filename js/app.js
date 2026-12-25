import * as THREE from 'three'
import { loadGeo } from './geo.js'
import { Stage, LIGHTS } from './stage.js'
import { Character, DEFAULT, normalise, clone } from './character.js'
import { Guest } from './guest.js'
import { POSES, JOINTS, expand, mirror } from './poses.js'
import { GARMENTS, FABRICS, PATTERNS } from './wear.js'
import { BEARDS } from './fur.js'
import { SPOTS } from './skin.js'
import { TATTOOS } from './tattoos.js'
import { STARTERS } from './presets.js'
import { PACKS, openAll, listItems, importItem } from './packs.js'
import { icon } from './icons.js'
import * as store from './store.js'
import * as models from './models.js'
import { Tailor } from './tailor.js'
import { checkup } from './checkup.js'

const $ = s => document.querySelector(s), app = $('#app'), panel = $('#panel')
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
/** el('div.cls', {onclick, ...}, ...children) */
function el(tag, props = {}, ...kids) {
  const [t, ...c] = tag.split('.'), e = document.createElement(t); if (c.length) e.className = c.join(' ')
  for (const [k, v] of Object.entries(props)) k === 'html' ? (e.innerHTML = v) : k === 'style' ? (e.style.cssText = v) : k in e && k !== 'list' ? (e[k] = v) : e.setAttribute(k, v)
  if (t === 'button') e.type = 'button'
  e.append(...kids.flat().filter(k => k != null && k !== false)); return e
}
let S = normalise(null), C, stage, guest = null, step = 'model', tab = {}, us = (navigator.language || '').endsWith('US'), sliders = [], wardrobe = [], outfitSlot = 'top', ink = null, paint = { mode: 'paint', color: '#b3202a', size: 0.16, soft: 0.6, opacity: 0.8 }, bones = false
const cur = () => tab[step]

// ------------------------------------------------------------------ little helpers
let toastT, hintT
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200) }
const hint = m => { const t = $('#hint'); t.textContent = m; t.classList.toggle('show', !!m); clearTimeout(hintT); if (m) hintT = setTimeout(() => t.classList.remove('show'), 4200) }
/** Press and hold (or right-click) runs f; the tap that would follow is swallowed, and scrolling cancels it. */
function hold(e, f) {
  let t = 0, x = 0, y = 0; const stop = () => { clearTimeout(t); t = 0 }
  const fire = () => {
    stop(); const eat = c => { c.stopPropagation(); c.preventDefault() }, end = () => { removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true); setTimeout(() => removeEventListener('click', eat, true), 100) }
    addEventListener('click', eat, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true); navigator.vibrate?.(12); f()
  }
  e.addEventListener('pointerdown', d => { stop(); if (d.button || !d.isPrimary) return; x = d.clientX; y = d.clientY; t = setTimeout(fire, 500) })
  e.addEventListener('pointermove', d => { if (Math.hypot(d.clientX - x, d.clientY - y) > 10) stop() })
  for (const k of ['pointerup', 'pointercancel', 'pointerleave']) e.addEventListener(k, stop)
  e.addEventListener('contextmenu', c => { c.preventDefault(); if (t) fire(); else if ($('#modal').hidden || $('#modal').contains(e)) f() })
  return e
}
function modal(...kids) { const m = $('#modal'), box = el('div', { role: 'dialog' }, ...kids); m.replaceChildren(box); m.hidden = false; m.onclick = e => { if (e.target === m) closeModal() }; return box }
const closeModal = () => { $('#modal').hidden = true; $('#modal').replaceChildren() }
const act = (ic, title, sub, onclick, go) => el('button.act' + (go ? '.go' : ''), { onclick }, el('i', { html: icon(ic) }), el('span', {}, title, sub && el('small', {}, sub)), el('i', { html: icon('chev', 17) }))
const pickFile = (accept, many) => new Promise(r => { const i = el('input', { type: 'file', accept, multiple: !!many }); i.onchange = () => r(many ? [...i.files] : i.files[0]); i.click() })
function save(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000) }
async function hand(blob, name) { const f = new File([blob], name, { type: blob.type }); if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: 'Keggers' }); return } catch (e) { if (e.name === 'AbortError') return } } save(blob, name); toast('Saved ' + name) }
const fileName = ext => (S.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'kegger').toLowerCase() + ext
const toBlob = (c, t = 'image/png', q) => new Promise(r => c.toBlob(r, t, q))

// ------------------------------------------------------------------ changes, undo, autosave
let past = [], lastSnap = '', queue = Promise.resolve(), waiting = null, saveT
function remember() { if (guest) { clearTimeout(saveT); const id = guest.id, look = clone(G); saveT = setTimeout(() => models.update(id, { look }).catch(() => {}), 500); return } const j = JSON.stringify(S); if (j !== lastSnap) { if (lastSnap) past.push(lastSnap); if (past.length > 40) past.shift(); lastSnap = j; $('#undo').disabled = !past.length } clearTimeout(saveT); saveT = setTimeout(() => store.put('kv', 'current', S).catch(() => {}), 500) }
/** Redraw after a change. Rapid slider moves collapse into the newest one. */
function change(what) {
  if (waiting) { if (what === 'all' || waiting === 'all') waiting = 'all'; else waiting = [...new Set([...waiting.split(' '), ...what.split(' ')])].join(' '); return queue }
  waiting = what
  return (queue = queue.then(async () => { await new Promise(requestAnimationFrame); const w = waiting; waiting = null; if (guest) await guestApply(); else await C.apply(S, w); drawStats() }).catch(e => { waiting = null; console.error(e); toast('Something went wrong: ' + e.message) }))
}
const done = what => { const p = change(what); remember(); return p }
$('#undo').onclick = async () => { if (!past.length) return; const was = S.paint; S = JSON.parse(past.pop()); lastSnap = JSON.stringify(S); $('#undo').disabled = !past.length; if (was !== S.paint) await C.skin.restore(S.paint); await loadInk(); await change('all'); inkRedraw(); render() }

// ------------------------------------------------------------------ controls
function slider(label, get, set, what, { min = 0, max = 1, step: st = 0.01, fmt = v => Math.round(v * 100) + '%', cls } = {}) {
  const o = el('output'), i = el('input' + (cls ? '.' + cls : ''), { type: 'range', min, max, step: st, 'aria-label': label })
  const show = () => { i.style.setProperty('--p', (100 * (i.value - min)) / (max - min) + '%'); o.textContent = fmt(+i.value) }
  i.value = get(); show(); i.oninput = () => { set(+i.value); show(); what && change(what) }; i.onchange = () => remember()
  return el('div.sl', {}, el('label', {}, label), i, o)
}
const signed = v => (v > 0 ? '+' : '') + Math.round(v * 100)
const chips = (list, get, set) => { const w = el('div.chips'); const draw = () => w.replaceChildren(...list.map(([v, l]) => el('button.chip' + (get() === v ? '.on' : ''), { onclick: () => { set(v); draw() } }, l))); draw(); return w }
const swatches = (list, get, set) => { const w = el('div.sw'); const draw = () => w.replaceChildren(...list.map(c => el('button' + (get() === c ? '.on' : ''), { style: `background:${c}`, 'aria-label': 'Colour ' + c, onclick: () => { set(c, true); draw() } })), el('label' + (get() && !list.includes(get()) ? '.on' : ''), { 'aria-label': 'Any colour' }, el('input', { type: 'color', value: get() || '#888888', oninput: e => set(e.target.value), onchange: e => { set(e.target.value, true); draw() } }))); draw(); return w }
const cap = (t, ...x) => el('div.cap', {}, el('span', {}, t), ...x)
const pic = src => el('div.pic', {}, src ? el('img', { src, alt: '', loading: 'lazy', draggable: false, onerror() { this.remove() } }) : '')
const tile = (label, src, on, onclick, cls = '') => el('button.tile' + cls + (on ? '.on' : ''), { onclick, 'aria-pressed': !!on }, pic(src), el('span', {}, label))
const toggle = (on, onclick, label) => el('button.tog' + (on ? '.on' : ''), { onclick, role: 'switch', 'aria-checked': !!on, 'aria-label': label })
const thumb = n => `assets/thumbs/${n}.webp`

// ------------------------------------------------------------------ navigation
const STEPS = [['model', 'cube', 'Model'], ['body', 'person', 'Body'], ['outfit', 'hanger', 'Outfit'], ['pose', 'pose', 'Pose'], ['share', 'share', 'Share']]
const TABS = { body: [['shape', 'Shape'], ['face', 'Face'], ['hair', 'Hair'], ['skin', 'Skin'], ['ink', 'Tattoos'], ['paint', 'Paint'], ['limbs', 'Limbs']], outfit: [['wear', 'Wardrobe'], ['cloth', 'Fabric']], pose: [['library', 'Poses'], ['scene', 'Scene'], ['aids', 'Mobility'], ['light', 'Lighting']], share: [['out', 'Share']] }
const tabsFor = s => (guest ? { body: [['shape', 'Shape']], outfit: [['wear', 'Wardrobe'], ['cloth', 'Fabric'], ['parts', 'Parts']], pose: [['library', 'Poses'], ['scene', 'Scene'], ['light', 'Lighting']], share: TABS.share }[s] : TABS[s])
async function go(s, t) {
  const was = step; step = s; app.dataset.step = s; app.classList.remove('down'); closeModal()
  if (s !== 'model') { const ts = tabsFor(s).map(x => x[0]); tab[s] = t || (ts.includes(tab[s]) ? tab[s] : ts[0]) }
  if (s === 'model') { home(); drawNav(); return }
  if (guest) await change('x'); else { C.prep = { tpose: s === 'body', bare: s === 'body' }; await change(was === s ? 'prep' : 'prep shape'); }
  stage.resize(); render(); frame(was === 'model')
}
function drawNav() { $('#nav').replaceChildren(...STEPS.map(([id, ic, l]) => el('button' + (id === step ? '.on' : ''), { onclick: () => go(id), html: icon(ic) + `<span>${l}</span>`, 'aria-current': id === step ? 'step' : 'false' }))); $('#back').style.visibility = step === 'model' ? 'hidden' : '' ; $('#who').innerHTML = step === 'model' ? 'Keggers' : esc(guest ? guest.name : S.name) + icon('caret', 13); $('#undo').disabled = !!guest || !past.length; drawFlip() }
$('#back').innerHTML = icon('back'); $('#undo').innerHTML = icon('undo'); $('#undo').disabled = true
$('#back').onclick = () => go(STEPS[Math.max(0, STEPS.findIndex(x => x[0] === step) - 1)][0])
$('#who').onclick = () => { if (step !== 'model') switcher() }
$('#prev').innerHTML = $('#next').innerHTML = icon('chev'); $('#prev').onclick = () => flip(-1); $('#next').onclick = () => flip(1)
function nameHim() { const i = el('input', { type: 'text', value: guest ? guest.name : S.name, maxLength: 40 }); modal(el('h2', {}, 'Rename'), i, el('button.btn.go', { style: 'width:100%', onclick: async () => { const v = i.value.trim(); if (v && guest) { guest.name = v; await models.update(guest.id, { name: v }); await loadLibrary() } else if (v) { S.name = v; remember() } drawNav(); closeModal() } }, 'Done')); i.focus(); i.select() }
$('#grab').onclick = () => { app.classList.toggle('down'); setTimeout(() => stage.resize(), 260) }
function render() {
  drawNav(); if (step === 'model') return
  $('#tabs').replaceChildren(...tabsFor(step).map(([id, l]) => el('button' + (id === cur() ? '.on' : ''), { role: 'tab', 'aria-selected': id === cur(), onclick: () => { tab[step] = id; render(); frame() } }, l))); $('#tabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  const y = panel.dataset.at === step + cur() ? panel.scrollTop : 0
  panel.replaceChildren(...[(guest ? GUEST : PANELS)[cur()]()].flat(3).filter(Boolean)); panel.dataset.at = step + cur(); panel.scrollTop = y; drawStats(); drawTools(); overlay()
  hint(step === 'body' && cur() === 'paint' ? (paint.mode === 'move' ? 'Drag to turn him' : 'Drag on his skin to paint') : step === 'body' && cur() === 'ink' && ink != null ? 'Tap his skin to place it' : step === 'pose' && cur() === 'library' && bones ? 'Drag a purple dot to move a joint' : '')
}

// ------------------------------------------------------------------ camera
const VIEWS = [['Front', 0], ['3/4', 0.6], ['Side', Math.PI / 2], ['Back', Math.PI], ['Top', 0, 1.35]]; let view = 0
function frame(now, close) {
  const H = guest ? guest.tall : S.height / 100, t = cur(); let shot
  const face = guest ? null : new THREE.Box3().setFromPoints([C.h.bone.head.getWorldPosition(new THREE.Vector3())]).getCenter(new THREE.Vector3())
  if (!guest && step === 'body' && (t === 'face' || t === 'hair')) shot = { center: [face.x, face.y + 0.055, face.z + 0.04], h: 0.36, w: 0.27, pitch: 0.02 }
  else if (step === 'body') shot = { center: [0, H * (t === 'shape' ? 0.52 : 0.6), 0], h: H * 1.12, w: t === 'shape' ? H * 0.95 : 0.8 }
  else { const b = guest ? guest.bounds() : C.bounds(), c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3()), sofa = step === 'pose' && S.scene.furn === 'couch'; shot = { center: [c.x, c.y, c.z], h: z.y * 1.08, w: Math.max(z.x, sofa ? 1.35 : 0.6) * 1.05, d: 0.25 } }
  shot.yaw = VIEWS[view][1] || (step === 'pose' && view === 0 ? 0.28 : 0); if (VIEWS[view][2]) { shot.pitch = VIEWS[view][2]; shot.h = Math.max(0.5, H * 0.42); shot.w = shot.h; shot.center = [shot.center[0], step === 'body' ? H * 0.9 : shot.center[1], shot.center[2]] } stage.look(shot, now); $('#reset-view').classList.remove('show')
}
const drawView = () => { $('#view').innerHTML = esc(VIEWS[view][0]) + icon('caret') }
$('#view').onclick = () => { ring = null; view = (view + 1) % VIEWS.length; drawView(); frame() }; $('#reset-view').onclick = () => { ring = null; view = 0; drawView(); frame() }
const tool = (ic, label, on, onclick) => el('button.tool' + (on ? '.on' : ''), { onclick, html: icon(ic), 'aria-label': label, title: label })
function drawTools() {
  const t = [step !== 'body' && tool('camera', 'Use this view as the Pick a Guy picture', false, setPicture)]
  if (step === 'body' && cur() === 'paint') t.push(tool('brush', 'Paint', paint.mode === 'paint', () => { paint.mode = 'paint'; render() }), tool('hand', 'Turn him', paint.mode === 'move', () => { paint.mode = 'move'; render() }), tool('drop', 'Erase', paint.mode === 'erase', () => { paint.mode = 'erase'; render() }))
  if (step === 'pose' || step === 'body') t.push(tool('bone', 'Show skeleton', bones, () => { bones = !bones; render() }))
  $('#tools').replaceChildren(...t.filter(Boolean)); stage.orbit.enabled = !(step === 'body' && cur() === 'paint' && paint.mode !== 'move')
}

// ------------------------------------------------------------------ home
async function home() {
  const mine = (await store.all('characters')).sort((a, b) => b[1].at - a[1].at), had = await store.get('kv', 'current')
  $('#home').replaceChildren(...[
    had && el('button.act.go', { onclick: async () => { await dropGuest(); go('body') } }, el('i', { html: icon('person') }), el('span', {}, 'Keep working on ' + S.name, el('small', {}, 'Picks up where you left off')), el('i', { html: icon('chev', 17) })),
    cap('Pick a guy', el('button', { onclick: openPackage }, 'Open a shared one')), el('div.grid.guys', {},
      el('button.tile.add', { onclick: () => addModels() }, el('div.pic', { html: icon('plus', 34) }), el('span', {}, 'Add a model')),
      [...library.map(m => [m.at, () => guyTile(m)]), ...mine.map(([id, c]) => [c.at, () => hold(tile(c.state.name, c.thumb && URL.createObjectURL(c.thumb), false, () => savedMenu(id, c)), () => savedMenu(id, c))])].sort((a, b) => b[0] - a[0]).map(x => x[1]()),
      STARTERS.map(p => hold(tile(p.name, thumb('start-' + p.id), false, () => begin({ ...clone(p.s), name: p.name, start: p.id })), () => toast(p.name + ' is built in and always starts fresh')))),
    el('p.note', {}, 'Who needs a six-pack when you’ve got a keg? Anything you add shows up here by itself: .glb, .obj, .stl, .ply, or a .zip of them. No skeleton needed. Hold a guy to reset or remove him. Everything stays on this device.'),
    cap('Get more clothes, hair & hats'), act('down', 'MakeHuman asset packs', 'Hundreds of free items. Download a pack, tap once to add it.', packs),
  ].filter(Boolean))
}
const guyTile = (m, on = false) => { const t = hold(tile(m.name, m.pic, on, () => openModel(m.id)), () => guyMenu(m)); if (m.holes) t.append(el('i.flag', { title: 'Quality check' }, m.holes === 1 ? '1 hole' : m.holes + ' holes')); return t }
const guyMenu = m => modal(el('h2', {}, m.name), act('undo', 'Reset to default', 'Back to how he was when you added him', () => resetModel(m.id)), act('trash', 'Remove', `Frees ${(m.size / 1e6).toFixed(1)} MB. Your original file is not touched.`, () => removeModel(m.id)))
/** What a saved guy started as: the file a friend sent, or the built-in guy he was made from. */
const origin = c => { const p = STARTERS.find(p => p.id === c.state.start); return c.first || (p && { ...clone(p.s), start: p.id }) }
async function resetSaved(id, c) {
  if (!confirm(`Reset ${c.state.name}? Your changes to him will be lost.`)) return; closeModal()
  const state = normalise({ ...origin(c), name: c.state.name, id }), shot = c.first ? c.firstPic || null : await fetch(thumb('start-' + state.start)).then(r => r.ok ? r.blob() : null).catch(() => null)
  await store.put('characters', id, { ...c, state: clone(state), thumb: shot })
  if (S.id === id) { S = state; ink = null; remember(); await C.skin.restore(S.paint); await loadInk(); await change('all'); inkRedraw() }
  await home(); toast(c.state.name + ' is back to default')
}
const savedMenu = (id, c) => modal(el('h2', {}, c.state.name), act('person', 'Open', null, () => begin(c.state), true), act('share', 'Send to a friend', 'A small file they can open in Keggers', () => sharePackage(c.state, c.thumb)), origin(c) && act('undo', 'Reset to default', 'Back to how he started', () => resetSaved(id, c)), act('trash', 'Delete', 'This can’t be undone', async () => { if (!confirm(`Delete ${c.state.name}? This can’t be undone.`)) return; await store.del('characters', id); closeModal(); home() }))
async function begin(s, to = 'body') { await dropGuest(); S = normalise(s); past = []; lastSnap = ''; remember(); past = []; $('#undo').disabled = true; ink = null; view = 0; drawView(); await C.skin.restore(S.paint); await loadInk(); C.prep = { tpose: to === 'body', bare: to === 'body' }; await change('all'); inkRedraw(); await go(to, to === 'body' ? 'shape' : 'library') }
async function openPackage() {
  const f = await pickFile('.json,.keg,application/json'); if (!f) return
  try {
    const d = JSON.parse(await f.text()); let s = d.keggers ? d.character : d
    if (d.wear) for (const a of d.wear) await store.put('wear', a.id, await unpackWear(a))
    if (s && s.v !== 2) { if (s.bmi == null) throw 0; s = { name: 'Old friend', age: +s.age, weight: s.bmi / 80, muscle: s.muscle / 100, height: 155 + s.height * 0.45, tone: s.skin / 100 } } // files from the first Keggers
    s = normalise(s); const id = (s.id = crypto.randomUUID()); const pic = /^data:image\/(webp|png|jpeg);base64,/.test(d.picture) ? await (await fetch(d.picture)).blob() : null
    const save = p => store.put('characters', id, { state: clone(s), first: clone(s), at: Date.now(), thumb: p, firstPic: p })
    await save(pic); await loadWardrobe(); await begin(s, 'pose') // make an entrance: dressed and posed
    if (!pic) await save(await toBlob(await quiet(() => stage.still(360, 360)), 'image/webp', 0.85)) // sent from an older Keggers
  } catch { toast('That file isn’t a Keggers character') }
}

// ------------------------------------------------------------------ body panels
const lb = k => (us ? Math.round(k * 2.2046) + ' lb' : k.toFixed(1) + ' kg'), ft = c => { if (!us) return Math.round(c) + ' cm'; const i = Math.round(c / 2.54); return `${Math.floor(i / 12)}′${i % 12}″` }
function drawStats() { const e = $('#stats'); if (!e || guest) return; const s = C.stats(), b = s.bmi; const w = b < 18.5 ? 'Skinny' : b < 25 ? 'Trim' : b < 30 ? 'Dad bod' : b < 38 ? 'Pony keg' : 'Full keg'; e.replaceChildren(...[['HEIGHT', ft(s.cm)], ['WEIGHT', lb(s.kg)], ['BMI', b.toFixed(1), w], ['BODY FAT', '~' + Math.round(s.fat) + '%']].map(([a, v, x]) => el('div.stat', {}, el('small', {}, a), el('b', {}, v), x && el('em', {}, x)))) }
const sh = (k, l) => slider(l, () => S.shape[k] || 0, v => (S.shape[k] = v), 'shape', { min: -1, max: 1, fmt: signed })
const deep = (obj, k, l, what, o) => slider(l, () => obj()[k], v => (obj()[k] = v), what, o)
const reset = f => el('button.btn.icon', { onclick: f, html: icon('undo'), 'aria-label': 'Reset' })
const R = (a, b) => a + Math.random() * (b - a), any = a => a[Math.floor(Math.random() * a.length)]
const worn = () => (guest ? (G.wear ||= {}) : S.wear)
const PANELS = {
  shape: () => [el('div.stats', { id: 'stats', onclick: () => { us = !us; render() } }),
    deep(() => S, 'height', 'Height', 'shape', { min: 145, max: 210, step: 1, fmt: ft }), deep(() => S, 'weight', 'Weight', 'shape', { max: 1.5, fmt: () => (C.s ? lb(C.stats().kg) : '') }), sh('belly', 'Belly'), deep(() => S, 'muscle', 'Muscle', 'shape'), slider('Age', () => S.age, v => { S.age = v; delete S.now }, 'shape skin', { min: 18, max: 90, step: 1, fmt: v => v }),
    timeMachine(),
    cap('Build'), deep(() => S, 'curves', 'Features', 'shape skin wear', { fmt: v => (v < 0.2 ? 'Masculine' : v < 0.4 ? 'Leans masc' : v <= 0.6 ? 'In between' : v <= 0.8 ? 'Leans fem' : 'Feminine') }), sh('cup', 'Chest'), sh('waist', 'Waist'), sh('shoulders', 'Shoulders'), sh('hips', 'Hips'), sh('butt', 'Butt'), sh('chin2', 'Double chin'), sh('tone', 'Ab definition'),
    el('div.btns', {}, reset(() => { if (S.now) travel(0); S.shape = clone(DEFAULT.shape); S.more = {}; for (const k of ['height', 'weight', 'muscle', 'curves']) S[k] = DEFAULT[k]; done('shape skin wear'); render() }), el('button.btn.go', { onclick: () => { S.height = Math.round(R(155, 195)); S.curves = Math.random(); S.weight = R(0.35, 1.2); S.muscle = R(0.2, 0.9); S.shape = { belly: R(0, 0.9), waist: R(-0.3, 0.3), shoulders: R(-0.4, 0.6), hips: R(-0.3, 0.3), chin2: R(0, 0.5), cup: R(-0.5, 0.5) }; done('shape skin wear'); render() }, html: icon('dice') + 'Randomize Body' })),
    cap('Fine tuning'), el('p.note', {}, 'MakeHuman’s full set of sliders. They all work offline.'), ...sliders.slice(0, 7).map(moreGroup)],
  face: () => [cap('Heritage'), deep(() => S, 'african', 'African', 'shape'), deep(() => S, 'asian', 'Asian', 'shape'), deep(() => S, 'european', 'European', 'shape'),
    cap('Head shape'), chips([['natural', 'Natural'], ['round', 'Round'], ['oval', 'Oval'], ['square', 'Square'], ['rectangular', 'Long'], ['triangular', 'Heavy jaw'], ['diamond', 'Diamond']], () => S.headShape, v => { S.headShape = v; done('shape') }),
    cap('Expression'), chips([['', 'Neutral'], ['smile', 'Smile'], ['smirk', 'Big grin'], ['frown', 'Grumpy'], ['worry', 'Uh-oh'], ['asleep', 'Passed out'], ['kiss', 'Mwah']], () => S.mood || '', v => { S.mood = v; S.expression = { smile: { smile: 0.8, squint: 0.2 }, smirk: { smile: 1.2, squint: 0.45, browup: 0.4 }, frown: { frown: 0.8, browdown: 0.9, squint: 0.2 }, worry: { browworry: 1, frown: 0.3 }, asleep: { closed: 1 }, kiss: { pout: 1, closed: 1 } }[v] || {}; done('shape') }),
    cap('Eyes'), chips([['brown', 'Brown'], ['brownlight', 'Hazel'], ['green', 'Green'], ['blue', 'Blue'], ['ice', 'Ice'], ['grey', 'Gray']], () => S.eyes, v => { S.eyes = v; done('face') }), sh('eyeSize', 'Eye size'), sh('eyeSpace', 'Eye spacing'), sh('eyeBags', 'Eye bags'),
    cap('Brows'), chips(['009', '012', '001', '008', '005', '010'].map((n, i) => ['eyebrow' + n, ['Bushy', 'Thick', 'Full', 'Angled', 'Slim', 'Thin'][i]]), () => S.brows, v => { S.brows = v; done('face') }),
    cap('Nose, mouth & jaw'), sh('noseWidth', 'Nose width'), sh('noseLength', 'Nose length'), sh('noseSize', 'Nose size'), sh('noseHump', 'Nose bump'), sh('mouthWidth', 'Mouth width'), sh('lips', 'Lips'), sh('jaw', 'Jaw'), sh('chin', 'Chin'), sh('cheekbones', 'Cheekbones'), sh('cheeks', 'Cheeks'), sh('faceFat', 'Face fullness'), sh('faceAge', 'Face age'), sh('ears', 'Ear size'), sh('earWing', 'Ears stick out'),
    el('div.btns', {}, reset(() => { for (const k of Object.keys(S.shape)) if (!['belly', 'waist', 'shoulders', 'hips', 'butt', 'chin2', 'tone'].includes(k)) delete S.shape[k]; S.headShape = 'natural'; S.expression = {}; S.mood = ''; done('shape'); render() }), el('button.btn.go', { html: icon('dice') + 'Randomize Face', onclick: () => { for (const k of ['noseWidth', 'noseLength', 'noseSize', 'noseHump', 'mouthWidth', 'lips', 'jaw', 'chin', 'cheekbones', 'cheeks', 'faceFat', 'ears', 'earWing', 'eyeSize', 'eyeSpace']) S.shape[k] = R(-0.6, 0.6); for (const k of ['african', 'asian', 'european']) S[k] = Math.random(); S.headShape = any(['natural', 'round', 'oval', 'square', 'rectangular']); done('shape'); render() } })),
    cap('Fine tuning'), ...sliders.slice(7).map(moreGroup)],
  hair: () => [cap('Hair'), el('div.grid.sm', {}, [['bald', 'Bald'], ['buzz', 'Buzz cut'], ['short04', 'Slicked'], ['short02', 'Short'], ['short01', 'Textured'], ['short03', 'Shaggy'], ['afro01', 'Afro'], ['bob01', 'Bob'], ['bob02', 'Sleek bob'], ['long01', 'Long'], ['ponytail01', 'Ponytail'], ['braid01', 'Braid']].map(([v, l]) => tile(l, thumb('hair-' + v), S.hair.style === v, () => { S.hair.style = v; done('hair'); render() })), wardrobe.filter(w => w.slot === 'hair').map(w => tile(w.name, w.pic, S.hair.style === w.id, () => { S.hair.style = w.id; done('hair'); render() }))),
    deep(() => S.hair, 'line', 'Receding', 'hair'), deep(() => S.hair, 'gray', 'Gray', 'hair'), cap('Color'), swatches(['#100d0c', '#2a201a', '#4a3020', '#7a5230', '#b08a4e', '#8a3a1c'], () => S.hair.color, (c, end) => { S.hair.color = c; change('hair'); end && remember() }),
    cap('Beard'), el('div.grid.sm', {}, [['none', 'None'], ...BEARDS].map(([v, l]) => tile(l, thumb('beard-' + v), S.hair.beard === v, () => { S.hair.beard = v; done('hair'); render() }))),
    deep(() => S.hair, 'beardDens', 'Beard density', 'hair'), deep(() => S.hair, 'beardLen', 'Beard length', 'hair', { fmt: v => (0.3 + v * 5.5).toFixed(1) + ' cm' }), cap('Body hair'), deep(() => S.hair, 'body', 'Amount', 'hair'), deep(() => S.hair, 'pattern', 'Spread', 'hair')],
  skin: () => { const c = S.conditions, q = o => ({ ...o }); const cond = (k, ic, name, sub, extra) => { const on = c[k] > 0; return el('div', {}, el('div.row', { style: on ? 'border:0;padding-bottom:0' : '' }, el('div.dot', { html: icon(ic) }), el('div.t', {}, el('b', {}, name), el('small', {}, sub)), toggle(on, () => { c[k] = on ? 0 : 0.55; done('skin'); render() }, name)), on && deep(() => c, k, 'Amount', 'skin', q({ min: 0.02 })), on && extra) }
    return [deep(() => S, 'tone', 'Skin tone', 'skin', { cls: 'tone', fmt: v => (v < 0.2 ? 'Fair' : v < 0.4 ? 'Light' : v < 0.6 ? 'Tan' : v < 0.8 ? 'Brown' : 'Deep') }), deep(() => S, 'warmth', 'Warmth', 'skin'), deep(() => c, 'rosy', 'Rosy cheeks', 'skin'), cap('Conditions'),
      cond('port', 'drop', 'Port-wine stain', 'Choose where it sits', chips(Object.keys(SPOTS).map(k => [k, k]), () => c.portAt, v => { c.portAt = v; done('skin') })), cond('vitiligo', 'sun', 'Vitiligo', 'Lighter patches'), cond('freckles', 'dice', 'Freckles', 'Face, shoulders and arms'), cond('ageSpots', 'grid', 'Age spots', 'Larger, softer spots'),
      el('div.btns', {}, el('button.btn.go', { html: icon('dice') + 'Randomize All', onclick: () => { S.tone = Math.random(); S.warmth = R(0.3, 0.7); c.rosy = R(0, 0.7); c.port = Math.random() < 0.3 ? R(0.4, 1) : 0; c.portAt = any(Object.keys(SPOTS)); c.vitiligo = Math.random() < 0.3 ? R(0.2, 0.8) : 0; c.freckles = Math.random() < 0.5 ? R(0.1, 1) : 0; c.ageSpots = Math.random() < 0.3 ? R(0.1, 0.8) : 0; done('skin'); render() } }))] },
  ink: () => { const t = ink != null && S.tattoos[ink]; return [cap('Tattoos'), el('div.grid.sm', {}, Object.entries(TATTOOS).map(([k, v]) => tile(v.label, v.url, t && t.image === k, () => addInk(k), '.ink')), el('button.tile', { onclick: importInk }, el('div.pic', { html: icon('plus') }), el('span', {}, 'Import'))),
    S.tattoos.length > 0 && cap('On his skin'), S.tattoos.length > 0 && el('div.chips', {}, S.tattoos.map((x, i) => el('button.chip' + (i === ink ? '.on' : ''), { onclick: () => { ink = i; render() } }, `${i + 1}. ${TATTOOS[x.image]?.label || 'Imported'}`))),
    t ? [el('p.note', {}, 'Tap anywhere on his skin to move it. Tattoos wrap around the body and bend with it.'), slider('Rotation', () => t.rot, v => { t.rot = v; inkRedraw() }, null, { min: -180, max: 180, step: 1, fmt: v => v + '°' }), slider('Size', () => t.size, v => { t.size = v; inkRedraw() }, null, { min: 0.3, max: 6, step: 0.05, fmt: v => (us ? (v * 3.94).toFixed(1) + ' in' : Math.round(v * 10) + ' cm') }), slider('Opacity', () => t.opacity, v => { t.opacity = v; inkRedraw() }), el('div.row', {}, el('div.t', {}, el('b', {}, 'Wrap around'), el('small', {}, 'Off: flat, like a stamp')), toggle(t.wrap, () => { t.wrap = !t.wrap; inkRedraw(); remember(); render() }, 'Wrap')), el('div.btns', {}, el('button.btn', { html: icon('trash') + 'Remove', onclick: () => { S.tattoos.splice(ink, 1); ink = null; inkRedraw(); remember(); render() } }), el('button.btn.go', { onclick: () => { ink = null; render() } }, 'Done'))] : el('p.note', {}, 'Pick a design, then tap where you want it. Import your own picture for custom work; clear backgrounds look best.')].flat() },
  paint: () => [cap('Airbrush'), swatches(['#b3202a', '#1d4fb8', '#1f8a4c', '#f2c230', '#f4f1ec', '#141216', '#d8733a', '#7440dc'], () => paint.color, c => { paint.color = c; if (paint.mode === 'erase') paint.mode = 'paint'; drawTools() }), slider('Size', () => paint.size, v => (paint.size = v), null, { min: 0.03, max: 1, fmt: v => (v * 10).toFixed(1) + ' cm' }), slider('Softness', () => paint.soft, v => (paint.soft = v), null), slider('Opacity', () => paint.opacity, v => (paint.opacity = v), null, { min: 0.05 }),
    el('p.note', {}, 'Paint goes on the skin itself, so it stays put when he changes shape or moves. Pick the hand to turn him; two fingers don’t paint.'), el('div.btns', {}, el('button.btn', { html: icon('trash') + 'Clear paint', onclick: () => { C.skin.wipe(); S.paint = null; remember(); stage.touch() } }))],
  limbs: () => [el('p.note', { style: 'margin-top:0' }, 'Every body counts. Set each limb on its own.'), ...[['armL', 'Left arm'], ['armR', 'Right arm'], ['legL', 'Left leg'], ['legR', 'Right leg']].map(([k, l]) => [cap(l), chips([['full', 'Full'], ['none', 'Amputee'], ['prosthetic', 'Prosthetic']], () => S.limbs[k], v => { S.limbs[k] = v; done('limbs'); render() }), S.limbs[k] !== 'full' && el('div', { style: 'margin-top:8px' }, chips(k[0] === 'a' ? [['end', 'At the wrist'], ['mid', 'Below the elbow'], ['high', 'Above the elbow']] : [['end', 'At the ankle'], ['mid', 'Below the knee'], ['high', 'Above the knee']], () => S.cut[k], v => { S.cut[k] = v; done('limbs') }))]).flat(), el('p.note', {}, 'Wheelchair, crutches and canes are in Pose → Mobility.')],

  // ---- outfit
  wear: () => { const names = [['top', 'Tops'], ['bottom', 'Pants'], ['full', 'Full'], ['feet', 'Shoes'], ['hat', 'Hats'], ['face', 'Glasses'], ['hands', 'Gloves']]; const mine = wardrobe.filter(w => w.slot === outfitSlot), std = Object.entries(GARMENTS).filter(([, g]) => g.slot === outfitSlot), on = worn()[outfitSlot]?.id
    const wear = id => { const w = worn(); if (id == null) delete w[outfitSlot]; else { w[outfitSlot] = { id }; if (outfitSlot === 'full') { delete w.top; delete w.bottom } else if (outfitSlot === 'top' || outfitSlot === 'bottom') delete w.full } done('wear'); render() }
    return [guest && tailor.kind === 'head' && el('p.note', {}, 'This one is only a head, so hats and glasses are what fit.'), chips(names, () => outfitSlot, v => { outfitSlot = v; render() }), el('div', { style: 'height:14px' }), el('div.grid', {}, tile('None', '', !on, () => wear(null)), std.map(([id, g]) => tile(g.label, thumb('wear-' + id), on === id, () => wear(id))), mine.map(w => { const t = tile(w.name, w.pic, on === w.id, () => wear(w.id)); t.oncontextmenu = e => { e.preventDefault(); wearMenu(w) }; return t })), mine.length > 0 && el('button.link', { style: 'margin-top:12px', onclick: manage }, 'Manage downloaded items'), el('div', { style: 'height:16px' }), act('down', 'Get more', 'Free MakeHuman packs: shirts, hats, shoes, hair', packs)] },
  cloth: () => { const slots = ['full', 'top', 'bottom', 'feet', 'hat'].filter(s => worn()[s]); if (!slots.length) return el('p.note', {}, 'He isn’t wearing anything yet. Pick something in Wardrobe first.'); if (!slots.includes(PANELS.at)) PANELS.at = slots[0]; const o = worn()[PANELS.at], g = GARMENTS[o.id] || {}, ch = end => { change('wear'); end && remember() }
    return [chips(slots.map(s => [s, GARMENTS[worn()[s].id]?.label || wardrobe.find(w => w.id === worn()[s].id)?.name || s]), () => PANELS.at, v => { PANELS.at = v; render() }), cap('Color'), swatches(['#17171a', '#6d6d70', '#ece9e2', '#1c2340', '#7a2a2a', '#2d4a34', '#5a4a34', '#532a5e'], () => o.color || g.color, (c, end) => { o.color = c; ch(end) }),
      cap('Fabric'), chips(FABRICS.map(f => [f, f[0].toUpperCase() + f.slice(1)]), () => o.fabric || g.fabric || 'cotton', v => { o.fabric = v; delete o.roughness; o.color ||= g.color || '#6d6d70'; ch(true); render() }), cap('Pattern'), chips(PATTERNS.map(f => [f, f === 'candycane' ? 'Candy cane' : f[0].toUpperCase() + f.slice(1)]), () => o.pattern || 'none', v => { o.pattern = v; o.color ||= g.color || '#6d6d70'; ch(true) }),
      slider('Pattern scale', () => o.scale ?? 0.4, v => (o.scale = v), 'wear'), slider('Roughness', () => o.roughness ?? { silk: 0.34, leather: 0.42 }[o.fabric || g.fabric] ?? 0.88, v => (o.roughness = v), 'wear', { min: 0.1, fmt: v => v.toFixed(2) }), el('div.btns', {}, el('button.btn', { html: icon('undo') + 'Original look', onclick: () => { worn()[PANELS.at] = { id: o.id }; ch(true); render() } }))] },

  // ---- pose
  library: () => [cap('Pose library', el('button', { onclick: () => { S.pose = { id: 'casual', edit: null, flip: false }; if (S.scene.mobility === 'wheelchair') S.scene.mobility = 'none'; done('scene'); render(); frame() } }, 'Reset pose')), el('div.grid', {}, Object.entries(POSES).filter(([, p]) => !p.hidden).map(([id, p]) => tile(p.label, thumb('pose-' + id), !S.pose.edit && S.pose.id === id && S.scene.mobility !== 'wheelchair', () => setPose(id)))),
    el('div.btns', {}, el('button.btn', { html: icon('flip') + 'Mirror', onclick: () => { if (S.pose.edit) S.pose.edit = mirror(S.pose.edit); else S.pose.flip = !S.pose.flip; done('pose') } }), el('button.btn' + (bones ? '.go' : ''), { html: icon('bone') + (bones ? 'Done moving' : 'Move joints'), onclick: () => { bones = !bones; render() } })),
    cap('Head & body'), ...[['neck', 1, 'Turn head'], ['neck', 0, 'Nod'], ['neck', 2, 'Tilt head'], ['spine', 0, 'Bend'], ['spine', 1, 'Twist']].map(([k, i, l]) => slider(l, () => C.poseNow(S)[k][i], v => { edit()[k][i] = v }, 'pose', { min: -50, max: 50, step: 1, fmt: v => v + '°' })), slider('Fists', () => C.poseNow(S).curl, v => { edit().curl = v }, 'pose')],
  scene: () => [cap('Place'), chips([['studio', 'Studio'], ['living', 'Living room']], () => S.scene.room, v => { S.scene.room = v; done('scene') }), cap('Furniture'), chips([['none', 'None'], ['couch', 'Couch'], ['armchair', 'Armchair'], ['chair', 'Chair'], ['stool', 'Bar stool']], () => S.scene.furn, v => { S.scene.furn = v; if (v !== 'none' && S.scene.mobility === 'wheelchair') S.scene.mobility = 'none'; const seated = (S.pose.edit || POSES[S.pose.id]).seat; if (v === 'couch' && !seated) S.pose = { id: 'albundy', edit: null, flip: false }; else if (v !== 'none' && !seated) S.pose = { id: 'sit', edit: null, flip: false }; else if (v === 'none' && seated) S.pose = { id: 'casual', edit: null, flip: false }; done('scene').then(() => frame()) }), ['couch', 'armchair'].includes(S.scene.furn) && [cap('Upholstery'), swatches(['#32231b', '#4a3f34', '#1c1c20', '#5a1f1d', '#2c3f35', '#2b3350'], () => S.scene.color, (c, end) => { S.scene.color = c; change('scene'); end && remember() })], el('p.note', {}, 'Al Bundy mode: pick the couch. To stand beside the furniture, choose a standing pose.')].flat(),
  aids: () => [cap('Mobility & aids'), ...[['none', 'None', 'Nothing in hand', 'person'], ['wheelchair', 'Wheelchair', 'Seated, arms on the rests', 'spin'], ['crutches', 'Forearm crutches', 'One in each hand', 'plus'], ['cane', 'Cane', 'Right hand', 'chev'], ['white', 'White cane', 'For blind and low-vision folks', 'chev']].map(([v, l, sub, ic]) => el('div.row', {}, el('div.dot', { html: icon(ic) }), el('div.t', {}, el('b', {}, l), el('small', {}, sub)), toggle(S.scene.mobility === v, () => { S.scene.mobility = v; if (v === 'wheelchair') { S.scene.furn = 'none'; S.pose.edit = null } else if (POSES[S.pose.id]?.seat && v !== 'none') { S.pose = { id: 'stand', edit: null, flip: false }; S.scene.furn = 'none' } else if (v !== 'none') S.pose = { id: 'stand', edit: null, flip: false }; else if (POSES[S.pose.id]?.seat && S.scene.furn === 'none') S.pose = { id: 'casual', edit: null, flip: false }; done('scene').then(() => frame()); render() }, l))), el('p.note', {}, 'Prosthetic limbs are in Body → Limbs.')],
  light: () => [cap('Lighting'), chips(Object.entries(LIGHTS).map(([k, v]) => [k, v.label]), () => S.scene.light, v => { S.scene.light = v; stage.light(v); remember() }), el('p.note', {}, 'The camera button makes this view the picture on Pick a Guy. To save or send a full-size picture, use Share → Render still.')],
  out: () => [cap('Current settings'), !guest && el('div.stats', { id: 'stats' }), act('camera', 'Render still', 'Full-size picture', still, true), act('spin', 'Render turntable', 'A short spinning video', turntable), !guest && act('save', 'Save to My Characters', S.name, saveCharacter), !guest && act('share', 'Send to a friend', 'A small file they open in Keggers', async () => sharePackage(S, await toBlob(await quiet(() => stage.still(360, 360)), 'image/webp', 0.85))), act('cube', 'Export glTF', 'For Blender and other 3D apps (.glb)', exportGLB), act('phone', 'Export USDZ', 'View in AR on iPhone and iPad', exportUSDZ), el('p.note', {}, 'Nothing is uploaded. Pictures and files go only where you send them.')],
}
/** Same guy, other years: S.now keeps today's values so "Today" always brings him back. */
function timeMachine() {
  const now = S.now || { age: S.age }, at = S.now ? S.age - S.now.age : 0, list = [-20, -10, 0, 10, 20].filter(d => !d || (now.age + d >= 18 && now.age + d <= 90))
  return [cap('Time machine'), chips(list.map(d => [d, d ? `${Math.abs(d)} years ${d < 0 ? 'ago' : 'on'}` : 'Today']), () => at, travel)]
}
function travel(d) {
  const n = S.now || { age: S.age, muscle: S.muscle, gray: S.hair.gray, line: S.hair.line, style: S.hair.style, spots: S.conditions.ageSpots }, k = d / 20, lim = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), bald = n.style === 'bald'
  S.age = n.age + d; S.muscle = lim(n.muscle - 0.12 * k); S.hair.gray = d < 0 ? n.gray * lim(1 + k * 1.1) : lim(n.gray + 0.55 * k); S.hair.style = bald && d < 0 ? 'buzz' : n.style
  S.hair.line = bald && d < 0 ? (d < -10 ? 0.25 : 0.6) : lim(n.line + (d < 0 ? 0.35 : 0.3) * k); S.conditions.ageSpots = lim(n.spots + (S.age > 55 ? 0.35 : 0.1) * k)
  if (d) S.now = n; else delete S.now
  done('shape skin hair'); render()
}
function moreGroup([title, rows]) { const d = el('details', {}, el('summary', {}, title, el('small', {}, rows.length + ' sliders'))); d.ontoggle = () => { if (d.open && d.children.length < 2) d.append(el('div', {}, rows.map(([l, lo, hi]) => { const k = hi.join(); return slider(l, () => S.more[k]?.[0] || 0, v => { if (v) S.more[k] = [v, lo, hi]; else delete S.more[k] }, 'shape', { min: lo.length ? -1 : 0, max: 1, fmt: signed }) }))) }; return d }
function edit() { if (!S.pose.edit) { S.pose.edit = clone(C.poseNow(S)); S.pose.flip = false } return S.pose.edit }
function setPose(id) { S.pose = { id, edit: null, flip: false }; const seat = POSES[id].seat; if (S.scene.mobility !== 'none' && (seat || S.scene.mobility === 'wheelchair')) S.scene.mobility = 'none'; if (seat && S.scene.furn === 'none') S.scene.furn = id === 'sit' ? 'chair' : 'couch'; done('scene').then(() => frame()); render() }

// ------------------------------------------------------------------ tattoos
async function loadInk() { const need = new Set(S.tattoos.map(t => t.image)); for (const k of need) if (!C.tattooImages.has(k)) { const src = TATTOOS[k]?.url || k; try { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = c.height = 512; const s = Math.min(512 / im.width, 512 / im.height), w = im.width * s, h = im.height * s; c.getContext('2d').drawImage(im, (512 - w) / 2, (512 - h) / 2, w, h); const t = new THREE.CanvasTexture(c); t.premultiplyAlpha = false; t.anisotropy = 8; C.tattooImages.set(k, t) } catch { /* unreadable picture: skip it */ } } }
let inkT; function inkRedraw() { cancelAnimationFrame(inkT); inkT = requestAnimationFrame(() => { C.skin.tattoos(S.tattoos, C.tattooImages); stage.touch() }) }
async function addInk(image) {
  if (S.tattoos.length >= 24) return toast('That’s 24 tattoos. He’s full.')
  if (ink != null) S.tattoos[ink].image = image
  else { S.tattoos.push({ image, rot: 0, size: 1.5, opacity: 0.9, wrap: true, ...C.wrapAt({ at: new THREE.Vector3(2.45, 4.55, 0.55), bone: 'upperarm01.L' }) }); ink = S.tattoos.length - 1; view = 1; drawView(); frame() }
  await loadInk(); inkRedraw(); remember(); render()
}
async function importInk() { const f = await pickFile('image/*'); if (!f) return; try { const b = await createImageBitmap(f), s = Math.min(1, 512 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = b.width * s; c.height = b.height * s; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); addInk(c.toDataURL('image/webp', 0.9)) } catch { toast('That picture couldn’t be read') } }

// ------------------------------------------------------------------ touching the character
const cv = () => stage.renderer.domElement, ray = new THREE.Raycaster(), ptr = new THREE.Vector2()
const aim = e => { const r = cv().getBoundingClientRect(); ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); ray.setFromCamera(ptr, stage.camera); return ray.ray }
let stroke = null, drag = null, down = null; const fingers = new Set()
function wire() {
  const c = cv()
  c.addEventListener('pointerdown', e => {
    fingers.add(e.pointerId); down = [e.clientX, e.clientY]
    if (fingers.size > 1) { if (stroke) { stroke = null; C.skin.end() } return }
    if (step === 'pose' && bones) { const j = nearJoint(e); if (j) { drag = j; stage.orbit.enabled = false; c.setPointerCapture(e.pointerId); return } }
    if (!guest && step === 'body' && cur() === 'paint' && paint.mode !== 'move') { C.skin.begin(paint.color, paint.opacity, paint.mode === 'erase'); stroke = { last: null }; c.setPointerCapture(e.pointerId); dab(e) }
  }, true)
  c.addEventListener('pointermove', e => { if (stroke) for (const q of e.getCoalescedEvents?.().slice(-3) || [e]) dab(q); else if (drag) pull(e) })
  const up = e => {
    fingers.delete(e.pointerId)
    if (stroke) { stroke = null; C.skin.end(); stage.touch(); setTimeout(() => { S.paint = C.skin.paintURL(); remember() }, 60) }
    if (drag) { drag = null; stage.orbit.enabled = true; remember() }
    else if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7 && !guest && step === 'body' && cur() === 'ink' && ink != null) { const h = C.pick(aim(e)); if (h) { Object.assign(S.tattoos[ink], C.wrapAt(h)); inkRedraw(); remember() } }
    down = null
  }
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up)
  stage.orbit.addEventListener('start', () => { stage.move = null; $('#reset-view').classList.add('show') })
  stage.before.push(overlay)
}
function dab(e) { const h = C.pick(aim(e)); if (!h) { stroke.last = null; return } const from = stroke.last && stroke.last.distanceTo(h.at) < 1.2 ? stroke.last : h.at; C.skin.dab(from, h.at, h.n, paint.size, Math.max(0.05, paint.soft)); stroke.last = h.at; stage.touch() }
const LINES = [['root', 'spine03'], ['spine03', 'spine01'], ['spine01', 'neck01'], ['neck01', 'head'], ...['L', 'R'].flatMap(s => [['spine01', 'upperarm01'], ['upperarm01', 'lowerarm01'], ['lowerarm01', 'wrist'], ['root', 'upperleg01'], ['upperleg01', 'lowerleg01'], ['lowerleg01', 'foot']].map(p => p.map(n => (n === 'spine01' || n === 'root' ? n : `${n}.${s}`))))]
const HANDLE = { elbow: 'lowerarm01', wrist: 'wrist', knee: 'lowerleg01', ankle: 'foot' }, FROM = { elbow: 'upperarm01', wrist: 'lowerarm01', knee: 'upperleg01', ankle: 'lowerleg01' }
const boneOf = n => (guest ? guest.map[n] : C.h.bone[n])
const spot = n => boneOf(n)?.getWorldPosition(new THREE.Vector3())
const toScreen = v => { const p = v.clone().project(stage.camera); return [(p.x * 0.5 + 0.5) * cv().clientWidth, (0.5 - p.y * 0.5) * cv().clientHeight] }
function overlay() {
  const o = $('#overlay'), w = cv().clientWidth, h = cv().clientHeight, d = Math.min(2, devicePixelRatio); if (o.width !== w * d || o.height !== h * d) { o.width = w * d; o.height = h * d }
  const x = o.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); if (guest && ring && step === 'body') { x.strokeStyle = '#ff4d5e'; x.lineWidth = 3; const q = new THREE.Vector3(); let sx = 0, sy = 0, far = 0; const pts = ring.ring.map(([a, i]) => toScreen(guest.meshes[a].getVertexPosition(i, q).applyMatrix4(guest.meshes[a].matrixWorld))); for (const [a, b] of pts) { sx += a / pts.length; sy += b / pts.length } for (const [a, b] of pts) far = Math.max(far, Math.hypot(a - sx, b - sy)); x.beginPath(); x.arc(sx, sy, far + 9, 0, 7); x.stroke() }
  if (!bones || (step !== 'pose' && step !== 'body') || (guest && !guest.rigged)) return
  x.lineCap = 'round'; x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 4
  for (const [a, b] of LINES) { const p = spot(a), q = spot(b); if (!p || !q) continue; const [ax, ay] = toScreen(p), [bx, by] = toScreen(q); x.strokeStyle = 'rgba(236,226,196,.85)'; x.lineWidth = 5; x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke(); x.fillStyle = '#efe6c8'; for (const [cx, cy] of [[ax, ay], [bx, by]]) { x.beginPath(); x.arc(cx, cy, 4.5, 0, 7); x.fill() } }
  if (step === 'pose' && cur() === 'library') for (const k in JOINTS) { const v = spot(HANDLE[k.slice(0, -1)] + '.' + k.slice(-1)); if (!v) continue; const [px, py] = toScreen(v); x.fillStyle = drag?.k === k ? '#fff' : '#9b6bff'; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.arc(px, py, 10, 0, 7); x.fill(); x.stroke() }
}
function nearJoint(e) { if (cur() !== 'library' || (guest && !guest.rigged)) return null; const r = cv().getBoundingClientRect(); let best = 30, hit = null; for (const k in JOINTS) { const v = spot(HANDLE[k.slice(0, -1)] + '.' + k.slice(-1)); if (!v) continue; const [x, y] = toScreen(v), d = Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y); if (d < best) { best = d; hit = { k, v } } } return hit }
function pull(e) {
  const turn = guest ? -(G.turn || 0) * Math.PI / 2 : 0
  const [kind, i] = JOINTS[drag.k], j = drag.k.slice(0, -1), s = drag.k.slice(-1), n = stage.camera.getWorldDirection(new THREE.Vector3()), pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, drag.v), at = aim(e).intersectPlane(pl, new THREE.Vector3()); if (!at) return
  const from = spot(FROM[j] + '.' + s), len = from.distanceTo(drag.v), dir = at.sub(from), flat = Math.min(dir.length(), len * 0.999)
  // The finger gives two directions; the limb's own length says how far it must reach toward or away from the camera.
  const depth = drag.v.clone().sub(from).dot(n) < 0 ? -1 : 1, plane = dir.addScaledVector(n, -dir.dot(n)).setLength(Math.min(flat, len)); plane.addScaledVector(n, depth * Math.sqrt(Math.max(0, len * len - plane.lengthSq())))
  const p = guest ? (G.pose.edit ||= clone(expand(G.pose.id))) : edit(); plane.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn); if (kind === 'arm' || kind === 'fore') plane.applyQuaternion(chestTurn(p).invert())
  p[kind][i] = plane.normalize().toArray(); change('pose')
}
const chestTurn = p => { const q = a => new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0] * Math.PI / 180, a[1] * Math.PI / 180, -a[2] * Math.PI / 180, 'YXZ')); return q(p.hips).multiply(q(p.spine)) }

// ------------------------------------------------------------------ pictures and files
const quiet = async f => { const b = bones; bones = false; overlay(); try { return await f() } finally { bones = b; stage.touch() } }
async function still() { const v = cv(), k = 2160 / Math.max(v.clientWidth, v.clientHeight), c = await quiet(() => stage.still(Math.round(v.clientWidth * k), Math.round(v.clientHeight * k))), b = await toBlob(c), url = URL.createObjectURL(b); modal(el('img.shot', { src: url, alt: 'Your picture' }), act('share', 'Share or save', `${c.width} × ${c.height}`, () => hand(b, fileName('.png')), true), el('button.btn', { style: 'width:100%;margin-top:9px', onclick: closeModal }, 'Close')) }
async function turntable() {
  const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported(t)); if (!type) return toast('This browser can’t record video')
  const m = modal(el('h2', {}, 'Recording…'), el('p.note', {}, 'One full turn, about six seconds.'), el('div.bar', { style: 'width:100%' }, el('i')))
  $('#modal').onclick = null
  await quiet(async () => {
    const rec = new MediaRecorder(cv().captureStream(30), { mimeType: type, videoBitsPerSecond: 9e6 }), bits = []; rec.ondataavailable = e => bits.push(e.data); const end = new Promise(r => (rec.onstop = r)), t = stage.orbit.target.clone(), off = stage.camera.position.clone().sub(t), up = new THREE.Vector3(0, 1, 0), t0 = performance.now(); rec.start()
    await new Promise(r => { const f = () => { const k = Math.min(1, (performance.now() - t0) / 6000); stage.camera.position.copy(off).applyAxisAngle(up, k * Math.PI * 2).add(t); stage.touch(); m.querySelector('.bar i').style.width = k * 100 + '%'; k < 1 ? requestAnimationFrame(f) : r() }; f() })
    rec.stop(); await end; const b = new Blob(bits, { type: type.split(';')[0] }), ext = type.includes('mp4') ? '.mp4' : '.webm'; modal(el('video.shot', { src: URL.createObjectURL(b), autoplay: true, loop: true, muted: true, playsInline: true, style: 'width:100%;max-height:52dvh;border-radius:14px' }), act('share', 'Share or save', `${(b.size / 1e6).toFixed(1)} MB video`, () => hand(b, fileName(ext)), true), el('button.btn', { style: 'width:100%;margin-top:9px', onclick: closeModal }, 'Close'))
  })
}
/** The camera button: what you see now becomes the tile on Pick a Guy. A built-in guy is saved along with it, so the tile opens what it shows. */
async function setPicture() {
  try {
    if (!guest) { await saveCharacter(); return toast('New picture for ' + S.name + ' on Pick a Guy') }
    const { id, name } = guest, look = clone(G); clearTimeout(saveT)
    const pic = await toBlob(await quiet(() => stage.still(360, 360)), 'image/webp', 0.85); await models.update(id, { look, thumb: pic }); await loadLibrary(); toast('New picture for ' + name + ' on Pick a Guy')
  } catch (e) { console.error(e); toast('That picture couldn’t be saved') }
}
async function saveCharacter() { const c = await quiet(() => stage.still(360, 360)); const id = S.id || (S.id = crypto.randomUUID()); await store.put('characters', id, { ...(await store.get('characters', id)), at: Date.now(), state: clone(S), thumb: await toBlob(c, 'image/webp', 0.85) }); remember(); navigator.storage?.persist?.(); toast(S.name + ' saved to My Characters') }
const b64 = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b) }), KEYS = { refs: Uint16Array, w: Float32Array, off: Float32Array, uv: Float32Array, vert: Uint16Array, idx: Uint16Array, hide: Uint16Array }
async function packWear(a) { const o = { ...a }; delete o.pic; for (const k in KEYS) o[k] = await b64(new Blob([a[k]])); for (const k of ['diffuse', 'normal', 'thumb']) o[k] = a[k] ? await b64(a[k]) : null; return o }
async function unpackWear(o) { const a = { ...o }, blob = u => { if (!/^data:/.test(u)) throw new Error('bad file'); return fetch(u).then(r => r.blob()) }; for (const k in KEYS) a[k] = new KEYS[k](await (await blob(o[k])).arrayBuffer()); for (const k of ['diffuse', 'normal', 'thumb']) a[k] = o[k] ? await blob(o[k]) : null; if (!/^my-/.test(a.id)) throw new Error('bad file'); return a }
async function sharePackage(s, pic) { const used = [...Object.values(s.wear).map(w => w.id), s.hair.style].filter(i => i.startsWith('my-')), wear = []; for (const id of used) { const a = await store.get('wear', id); if (a) wear.push(await packWear(a)) } const c = clone(s); delete c.id; const picture = pic ? await b64(pic) : undefined; closeModal(); hand(new Blob([JSON.stringify({ keggers: 2, character: c, wear, picture })], { type: 'application/json' }), (s.name.replace(/[^\w-]+/g, '-') || 'kegger').toLowerCase() + '.json') }
/** A plain copy for other apps: custom shaders become ordinary textures and colours. */
function plain(still) {
  const g = new THREE.Group(), swap = (m, src) => { const o = new THREE.MeshStandardMaterial({ roughness: src.roughness, metalness: src.metalness || 0, side: src.side, name: m.name }); if (m.name === 'body') { o.map = new THREE.CanvasTexture(C.skin.canvas()); o.map.flipY = true; o.map.colorSpace = THREE.SRGBColorSpace } else { const u = src.userData.u; if (src.map && (!u || u.keep.value)) o.map = src.map; o.color.copy(u?.tint && !u.keep.value ? u.tint.value : src.color); o.normalMap = src.normalMap; if (src.alphaTest || src.transparent) { o.alphaTest = 0.4 } } return o }
  const list = guest ? [...guest.meshes, ...guest.worn].filter(m => m.visible) : [...C.h.meshes.values()]
  for (const m of list) {
    const mat = guest && !guest.worn.includes(m) ? m.material : swap(m, m.material)
    if (still || guest) { const ge = m.geometry.clone(); if (m.isSkinnedMesh) { const v = new THREE.Vector3(), P = ge.attributes.position; if (guest) { const src = m.geometry.attributes.position; for (let i = 0; i < P.count; i++) { m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld); P.setXYZ(i, v.x, v.y, v.z) } void src } else P.array.set(C.h.posed(m)) } else ge.applyMatrix4(m.matrixWorld); for (const k of ['skinIndex', 'skinWeight', 'tpos', 'tnor']) ge.deleteAttribute(k); ge.morphAttributes = {}; ge.computeVertexNormals(); const q = new THREE.Mesh(ge, mat); q.name = m.name; g.add(q) }
    else { const ge = m.geometry.clone(); for (const k of ['tpos', 'tnor']) ge.deleteAttribute(k); const q = new THREE.SkinnedMesh(ge, mat); q.name = m.name; g.add(q); q.userData.from = m }
  }
  return g
}
async function exportGLB() {
  toast('Packing the model…'); await new Promise(r => setTimeout(r, 60))
  try {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'); let out
    if (guest) out = plain(true)
    else { out = plain(false); const root = C.h.bones[0].clone(true), all = []; root.traverse(b => all.push(b)); const by = Object.fromEntries(all.map(b => [b.name, b])), sk = new THREE.Skeleton(C.h.bones.map(b => by[b.name]), C.h.skeleton.boneInverses.map(m => m.clone())); out.add(root); for (const m of out.children) if (m.isSkinnedMesh) m.bind(sk, new THREE.Matrix4()) }
    const buf = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: 2048 }); hand(new Blob([buf], { type: 'model/gltf-binary' }), fileName('.glb'))
  } catch (e) { console.error(e); toast('Export failed: ' + e.message) }
}
async function exportUSDZ() { toast('Packing the model…'); await new Promise(r => setTimeout(r, 60)); try { const { USDZExporter } = await import('three/addons/exporters/USDZExporter.js'), g = plain(true); g.traverse(m => { if (m.isMesh) for (const x of [].concat(m.material)) x.side = THREE.FrontSide }); g.updateMatrixWorld(true); hand(new Blob([await new USDZExporter().parseAsync(g, { maxTextureSize: 1024 })], { type: 'model/vnd.usdz+zip' }), fileName('.usdz')) } catch (e) { console.error(e); toast('Export failed: ' + e.message) } }

// ------------------------------------------------------------------ MakeHuman packs
async function loadWardrobe() { wardrobe = (await store.all('wear')).map(([id, a]) => ({ id, name: a.name, slot: a.slot, pic: a.thumb ? URL.createObjectURL(a.thumb) : '' })) }
function packs() {
  modal(el('h2', {}, 'MakeHuman asset packs'), el('p.note', {}, 'Free clothes, shoes, hats and hair. ', el('b', {}, '1.'), ' Tap a pack to download it. ', el('b', {}, '2.'), ' Tap ', el('b', {}, 'Add a pack'), ' and pick the zip. Everything in it lands in your wardrobe.'),
    act('box', 'Add a pack', 'Pick the .zip you downloaded', addPack, true), cap('Download'),
    ...PACKS.map(p => el('div.row', {}, el('div.t', {}, el('b', {}, p.title), el('small', {}, `${p.mb} MB · ${p.lic === 'CC0' ? 'free for any use' : 'credit the makers if you publish'}`)), el('a.chip', { href: p.page, target: '_blank', rel: 'noopener' }, 'See'), el('a.chip.on', { href: p.url, target: '_blank', rel: 'noopener', 'aria-label': 'Download ' + p.title }, 'Get'))),
    el('p.note', {}, el('a', { href: 'https://static.makehumancommunity.org/assets/assetpacks.html', target: '_blank', rel: 'noopener' }, 'Browse every pack on MakeHuman’s site'), '. Any clothes or hair pack from there works here too.'), el('button.btn', { style: 'width:100%', onclick: closeModal }, 'Done'))
}
async function addPack(f) {
  f = f instanceof Blob ? f : await pickFile('.zip,application/zip'); if (!f) return
  const bar = el('i'), msg = el('p.note', {}, 'Opening ' + f.name); modal(el('h2', {}, 'Adding clothes'), msg, el('div.bar', { style: 'width:100%' }, bar)); $('#modal').onclick = null
  try {
    const bad = [], zips = await openAll(f, bad), items = zips.flatMap(({ zip }) => listItems(zip).map(it => ({ ...it, zip }))); if (!items.length && zips.some(({ zip }) => zip.names.some(n => /\.(glb|gltf|obj|stl|ply)$/i.test(n)))) return addModels(f); if (!items.length) throw new Error('No clothes or hair in that zip')
    const slot = PACKS.find(p => f.name.startsWith(p.id))?.slot; let ok = 0
    for (const [i, it] of items.entries()) { msg.textContent = `${it.name} (${i + 1} of ${items.length})`; bar.style.width = (100 * i) / items.length + '%'; try { const a = await importItem(it.zip, it, slot, C.h.N); await store.put('wear', a.id, a); ok++ } catch (e) { if (e.name === 'QuotaExceededError') throw new Error('This device is out of storage'); bad.push(`${it.name}: ${e.message}`) } }
    await loadWardrobe(); if (slot && slot !== 'hair') outfitSlot = slot
    modal(el('h2', {}, ok ? `${ok} new items` : 'Nothing could be added'), el('p.note', {}, ok ? 'They’re in your wardrobe now, and they’ll work offline.' : ''), bad.length > 0 && el('details', {}, el('summary', {}, `${bad.length} couldn’t be used`), el('div', {}, bad.map(b => el('p.note', {}, b)))), el('button.btn.go', { style: 'width:100%', onclick: () => { closeModal(); if (step === 'model') go(slot === 'hair' ? 'body' : 'outfit', slot === 'hair' ? 'hair' : 'wear'); else render() } }, 'Try them on'))
  } catch (e) { modal(el('h2', {}, 'That didn’t work'), el('p.note', {}, e.message), el('button.btn', { style: 'width:100%', onclick: () => packs() }, 'Back')) }
}
const wearMenu = w => modal(el('h2', {}, w.name), cap('Where it goes'), chips([['top', 'Top'], ['bottom', 'Pants'], ['full', 'Full'], ['feet', 'Shoes'], ['hat', 'Hat'], ['face', 'Glasses'], ['hands', 'Gloves'], ['hair', 'Hair']], () => w.slot, async v => { const a = await store.get('wear', w.id); a.slot = v; await store.put('wear', w.id, a); C.imported.delete(w.id); await loadWardrobe(); w.slot = v }), act('trash', 'Remove from wardrobe', null, async () => { await store.del('wear', w.id); for (const k in S.wear) if (S.wear[k].id === w.id) delete S.wear[k]; if (S.hair.style === w.id) S.hair.style = 'buzz'; await done('wear hair'); await loadWardrobe(); closeModal(); render() }), el('button.btn', { style: 'width:100%;margin-top:9px', onclick: () => { closeModal(); render() } }, 'Done'))
const manage = () => modal(el('h2', {}, 'Downloaded items'), ...wardrobe.map(w => el('button.row', { style: 'width:100%;text-align:left', onclick: () => wearMenu(w) }, el('div.t', {}, el('b', {}, w.name), el('small', {}, w.slot)), el('i', { html: icon('chev', 17) }))))

// ------------------------------------------------------------------ your own model
let tailor = null, holes = [], G = null, library = [], loading = 0, carry = null // carry: the pose that follows you from model to model
async function loadLibrary() { const old = library; library = (await models.list()).map(m => ({ ...m, pic: m.thumb ? URL.createObjectURL(m.thumb) : '' })); setTimeout(() => old.forEach(m => m.pic && URL.revokeObjectURL(m.pic)), 2000) }
/** Toes point forward: spot a model with no skeleton that was saved facing away. */
function facing(g) {
  if (g.rigged) return 0; const b = g.bounds(), H = b.max.y - b.min.y, v = new THREE.Vector3(), lo = [1e9, -1e9], up = [1e9, -1e9]; if ((b.max.z - b.min.z) / H > 0.5) return 0
  for (const m of g.meshes) for (let i = 0, n = m.geometry.attributes.position.count; i < n; i++) { m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld); const y = (v.y - b.min.y) / H, r = y < 0.02 ? lo : y > 0.07 && y < 0.1 ? up : null; if (r) { r[0] = Math.min(r[0], v.z); r[1] = Math.max(r[1], v.z) } }
  return up[0] - lo[0] > (lo[1] - up[1]) + H * 0.015 ? 2 : 0
}
const fresh = g => { const real = g.size0 > 0.1 && g.size0 < 2.6; return { height: real ? g.size0 * 100 : 178, overall: 0, belly: 0, chest: 0, arms: 0, legs: 0, turn: (g.faces ??= facing(g)), morphs: {}, wear: {}, off: [], pose: { id: 'rest', edit: null } } }
async function addModels(f) {
  const files = f instanceof Blob ? [f] : Array.isArray(f) ? f : await pickFile('.glb,.gltf,.obj,.stl,.ply,.zip,model/gltf-binary,application/zip', true); if (!files?.length) return
  const bar = el('i'), msg = el('p.note', {}, 'Opening ' + files[0].name); modal(el('h2', {}, 'Adding models'), msg, el('div.bar', { style: 'width:100%' }, bar)); $('#modal').onclick = null
  const bad = [], ids = [], todo = [], packsIn = []; let renewed = 0, same = 0, twin = null
  try {
    for (const x of files) try { const found = await models.look(x); todo.push(...found.models); bad.push(...found.bad); if (found.wear) packsIn.push(x) } catch (e) { bad.push(`${x.name}: ${e.message}`) }
    if (!todo.length && packsIn.length && !bad.length) return addPack(packsIn[0])
    // The same file in the same place as last time: most likely a newer copy of it. Ask once for the lot.
    await loadLibrary(); const had = new Map(library.filter(m => m.from).map(m => [m.from, m])), again = todo.filter(m => had.has(m.from)).length
    const swap = again > 0 && await new Promise(ok => { modal(el('h2', {}, again === 1 ? `You already have ${had.get(todo.find(m => had.has(m.from)).from).name}` : `You already have ${again} of these`), el('p.note', {}, 'Update puts the new file in place of the old one and keeps its name and sliders.'), act('check', 'Update', null, () => ok(true), true), act('box', 'Keep both', null, () => ok(false))); $('#modal').onclick = null })
    modal(el('h2', {}, 'Adding models'), msg, el('div.bar', { style: 'width:100%' }, bar)); $('#modal').onclick = null
    if (swap) todo.sort((a, b) => had.has(b.from) - had.has(a.from)) // updates first, so copies are compared with what is here afterwards
    const seen = new Set(library.map(m => m.print).filter(Boolean))
    for (const [i, m] of todo.entries()) {
      msg.textContent = todo.length > 1 ? `${m.name} (${i + 1} of ${todo.length})` : m.name; bar.style.width = (100 * (i + 0.3)) / todo.length + '%'; await new Promise(r => setTimeout(r, 30))
      let g; try {
        const blob = await m.get(), print = await models.print(blob), old = swap && had.get(m.from)
        if (old ? old.print === print : seen.has(print)) { same++; twin = (old || library.find(x => x.print === print))?.id; continue }
        g = await Guest.load(blob, m.name, 1024); const pic = await portrait(g), n = checkup(g).length
        if (old) { await models.renew(old.id, blob, { thumb: pic, holes: n, print, look: { ...(old.look || fresh(g)), off: [] } }); ids.push(old.id); renewed++; seen.delete(old.print) } else ids.push(await models.add(m.name, blob, pic, fresh(g), n, m.from, print))
        seen.add(print)
      } catch (e) { console.warn(m.name, e); if (e.name === 'QuotaExceededError') throw new Error('This device is out of storage'); bad.push(`${m.name}: ${e.message}`) } finally { g?.dispose() }
    }
    navigator.storage?.persist?.(); await loadLibrary(); if (step === 'model') await home()
    if (guest && ids.includes(guest.id)) { const id = guest.id; G.off = []; await dropGuest(); await openModel(id) } // show the new version, not the old one
    if (ids.length === 1 && !bad.length && !packsIn.length) { closeModal(); return openModel(ids[0]) }
    if (!ids.length && todo.length === 1 && twin && !bad.length && !packsIn.length) { closeModal(); return openModel(twin) } // they already have it: just open it
    const fresh_ = ids.length - renewed, title = [fresh_ && `${fresh_} new model${fresh_ > 1 ? 's' : ''}`, renewed && `${renewed} updated`].filter(Boolean).join(', '), holed = library.filter(m => ids.includes(m.id) && m.holes).length
    modal(el('h2', {}, title || (same ? 'Nothing new' : 'Nothing could be added')), holed > 0 && el('p.note', {}, `${holed} of them ${holed > 1 ? 'have' : 'has'} holes. Look for the red badge.`), same > 0 && el('p.note', {}, `${same} skipped because you already have ${same > 1 ? 'exact copies' : 'an exact copy'}.`), ids.length > 0 && el('div.grid', { style: 'margin:12px 0' }, library.filter(m => ids.includes(m.id)).map(m => guyTile(m))), bad.length > 0 && el('details', { open: !ids.length }, el('summary', {}, `${bad.length} couldn’t be opened`), el('div', {}, bad.map(b => el('p.note', {}, b)))), packsIn.map(x => act('hanger', 'Add the clothes too', x.name + ' has MakeHuman clothes', () => addPack(x))), el('button.btn', { style: 'width:100%;margin-top:9px', onclick: closeModal }, 'Done'))
  } catch (e) { await loadLibrary().catch(() => {}); if (step === 'model') home(); modal(el('h2', {}, 'That didn’t work'), el('p.note', {}, e.message), el('button.btn', { style: 'width:100%', onclick: closeModal }, 'OK')) }
}
// Dropping files anywhere on the page adds them too.
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])]; if (f.length && C) addModels(f) })
/** A small picture of a model for its tile, taken in the studio while nothing else is showing. */
async function portrait(g) {
  const seen = [C.root.visible, C.set.visible, guest?.group.visible], cam = stage.camera, was = [cam.position.clone(), stage.orbit.target.clone(), stage.shot], b0 = bones
  bones = false; C.root.visible = C.set.visible = false; if (guest) guest.group.visible = false; stage.scene.add(g.group)
  try {
    const f = fresh(g); g.shape(f); settle(g, f.turn); const z = g.bounds().getSize(new THREE.Vector3()); cam.aspect = 1
    const shot = { center: [0, z.y / 2, 0], h: z.y * 1.06, w: z.x * 1.04, d: z.z / 2, yaw: 0.3 }; stage.look(shot, true); stage.still(320, 320); cam.aspect = 1; stage.look(shot, true)
    return await toBlob(stage.still(320, 320), 'image/webp', 0.85)
  } finally { stage.scene.remove(g.group); [C.root.visible, C.set.visible] = seen; if (guest) guest.group.visible = seen[2]; bones = b0; stage.shot = was[2]; stage.resize(); cam.position.copy(was[0]); stage.orbit.target.copy(was[1]); stage.touch() }
}
/** Stand a model on the floor, centred. */
function settle(g, turn = 0) { g.group.rotation.y = turn * Math.PI / 2; g.group.position.set(0, 0, 0); const b = g.bounds(), c = b.getCenter(new THREE.Vector3()); g.group.position.set(-c.x, -b.min.y, -c.z); g.tall = b.max.y - b.min.y; g.group.updateMatrixWorld(true) }
async function openModel(id, plain) { // plain: leave out the pose that follows you between models
  const m = library.find(x => x.id === id), turn = ++loading; if (!m) return; closeModal(); if (guest?.id === id) return step === 'model' ? go('body', 'shape') : undefined
  toast('Opening ' + m.name)
  let g; try { const blob = await models.file(id); if (!blob) throw new Error('its file is missing'); g = await Guest.load(blob, m.name) } catch (e) { console.error(e); return toast(`${m.name} couldn’t be opened: ${e.message}`) }
  if (turn !== loading) return g.dispose() // they already picked another one
  await queue; if (!guest) carry = { id: S.pose.id, edit: S.pose.flip ? mirror(S.pose.edit || expand(S.pose.id)) : S.pose.edit }; else if (guest.rigged) carry = G.pose; const pose = !plain && (step === 'pose' || step === 'share') ? carry : null
  clearTimeout(saveT); if (guest) { models.update(guest.id, { look: clone(G) }).catch(() => {}); stage.scene.remove(guest.group); guest.dispose() } else store.put('kv', 'current', S).catch(() => {})
  ring = null; g.id = id; guest = g; window.keggers.guest = g; G = { ...fresh(g), ...clone(m.look || {}) }; if (pose && g.rigged) G.pose = clone(pose)
  tailor?.strip(); tailor = new Tailor(C, g); g.shape(fresh(g)); settle(g, 0); holes = checkup(g); if ((m.holes || 0) !== holes.length) { m.holes = holes.length; models.update(id, { holes: holes.length }).catch(() => {}) } setParts()
  C.root.visible = false; C.set.visible = false; stage.scene.add(g.group); $('#toast').classList.remove('show')
  step === 'model' ? (view = 0, drawView(), go('body', 'shape')) : go(step)
}
async function dropGuest() { loading++; if (!guest) return; clearTimeout(saveT); await models.update(guest.id, { look: clone(G) }).catch(() => {}); await queue; stage.scene.remove(guest.group); tailor?.strip(); tailor = null; guest.dispose(); guest = null; window.keggers.guest = null; C.root.visible = true; C.set.visible = true; await loadLibrary(); await change('all') }
async function builtIn() { closeModal(); await dropGuest(); if (step === 'model') go('body', 'shape'); else go(step) }
/** Everyone you can switch to: the built-in guy first, then the added models. */
async function switcher() {
  const own = S.id && await store.get('characters', S.id).catch(() => null)
  modal(el('h2', {}, 'Switch model'), el('div.grid', { style: 'margin:12px 0' }, tile(S.name, own?.thumb ? URL.createObjectURL(own.thumb) : thumb('start-boss'), !guest, builtIn), library.map(m => guyTile(m, guest?.id === m.id))),
    act('plus', 'Add models', '.glb, .obj, .stl, .ply, or a .zip of them', () => addModels(), true), act('brush', 'Rename ' + (guest ? guest.name : S.name), null, nameHim), guest && act('trash', 'Remove ' + guest.name, 'Deletes it from Keggers. Your original file is not touched.', () => removeModel(guest.id)), el('button.btn', { style: 'width:100%;margin-top:9px', onclick: closeModal }, 'Close'))
}
function drawFlip() { const on = step !== 'model' && library.length > 0; $('#prev').hidden = $('#next').hidden = !on }
function flip(d) { const ids = [null, ...library.map(m => m.id)], id = ids[(ids.indexOf(guest?.id ?? null) + d + ids.length) % ids.length]; id ? openModel(id) : builtIn() }
async function removeModel(id) { const m = library.find(x => x.id === id); if (!m || !confirm(`Remove ${m.name} from Keggers? Your original file is not touched.`)) return; closeModal(); if (guest?.id === id) await dropGuest(); await models.remove(id); await loadLibrary(); go(step); toast(m.name + ' removed') }
async function resetModel(id) {
  const m = library.find(x => x.id === id); if (!m || !confirm(`Reset ${m.name}? Your sliders, outfit, pose and picture for him will be lost.`)) return; closeModal()
  const open = guest?.id === id; if (open) await dropGuest(); let g
  try { g = await Guest.load(await models.file(id), m.name, 1024); await models.update(id, { look: fresh(g), thumb: await portrait(g) }); toast(m.name + ' is back to default') } catch (e) { console.error(e); toast(`${m.name} couldn’t be reset: ${e.message}`) } finally { g?.dispose() }
  await loadLibrary(); if (step === 'model') home(); else if (open) openModel(id, true)
}
async function guestApply() {
  const g = guest; g.shape(G); setParts()
  await tailor.dress(G, () => { if (g.rigged) { g.pose(expand('tpose')); settle(g, 0) } else { g.pose(null); settle(g, G.turn) } }).catch(e => { console.error(e); toast('Those clothes wouldn’t fit: ' + e.message) }); if (g !== guest) return
  tailor.show(step !== 'body')
  g.pose(step === 'body' ? (g.rigged && G.pose.id !== 'rest' ? expand('tpose') : null) : G.pose.id !== 'rest' ? G.pose.edit || expand(G.pose.id) : null)
  settle(g, G.turn); C.set.clear(); stage.light(S.scene.light); g.group.updateMatrixWorld(true); stage.touch()
}
/** Parts of the model the person switched off, such as the clothes it came with. */
function setParts() { guest?.meshes.forEach((m, i) => (m.visible = !G.off?.includes(i))) }
const cm = m => (us ? (m * 39.37).toFixed(1) + ' in' : (m * 100).toFixed(1) + ' cm')
let ring = null // the hole being pointed out
function showHole(h) {
  const m = guest.meshes[h.at[0]], c = new THREE.Vector3(), v = new THREE.Vector3(); for (const [a, i] of h.ring) c.add(guest.meshes[a].getVertexPosition(i, v).applyMatrix4(guest.meshes[a].matrixWorld)); c.divideScalar(h.ring.length); void m
  const n = new THREE.Vector3(...h.n).applyAxisAngle(new THREE.Vector3(0, 1, 0), (G.turn || 0) * Math.PI / 2), r = Math.max(h.size * guest.group.scale.x * 5, guest.tall * 0.2)
  ring = h; stage.look({ center: c.toArray(), h: r, w: r, yaw: Math.atan2(n.x, n.z), pitch: THREE.MathUtils.clamp(Math.asin(n.y), -0.15, 1.45) }); $('#reset-view').classList.add('show')
}
const gs = (k, l, o) => slider(l, () => G[k], v => (G[k] = v), 'x', o || { min: -1, max: 2, fmt: signed })
const GUEST = {
  shape: () => { const i = guest.info; return [el('div.stats', {}, [['POINTS', i.verts.toLocaleString()], ['TRIANGLES', i.tris.toLocaleString()], ['BONES', i.bones], ['MATCHED', String(i.matched), guest.rigged ? 'Poseable' : '']].map(([a, v, x]) => el('div.stat', {}, el('small', {}, a), el('b', { style: 'font-size:15px' }, String(v)), x && el('em', {}, x)))),
    !guest.rigged && el('p.note', {}, i.bones ? `I couldn’t find these joints, so posing is off: ${i.missing.join(', ')}.` : 'This model has no skeleton, so it can’t be posed. You can still dress it, size it, light it and photograph it.'), i.clips > 0 && el('p.note', {}, `The file has ${i.clips} animation${i.clips > 1 ? 's' : ''}; Keggers doesn’t play them.`),
el('div.row', {}, el('div.t', {}, el('b', {}, 'Facing the wrong way?')), el('button.chip', { onclick: () => { G.turn = ((G.turn || 0) + 1) % 4; done('x').then(() => frame()) } }, 'Turn')),
    cap('Quality check'), holes.length ? holes.slice(0, 12).map(h => el('div.row', {}, el('div.t', {}, el('b', {}, 'Hole: ' + h.name), el('small', {}, 'About ' + cm(h.size * guest.group.scale.x) + ' across')), el('button.chip', { onclick: () => showHole(h) }, 'Show'))) : el('p.note', {}, '✓ No holes found. Tap Front, top left, to look from every side and from above.'), holes.length > 12 && el('p.note', {}, `…and ${holes.length - 12} smaller ones.`),
    cap('Size'), gs('height', 'Height', { min: 10, max: 230, step: 1, fmt: ft }), gs('overall', 'Fuller all over'), guest.rigged && [gs('belly', 'Belly'), gs('chest', 'Chest'), gs('arms', 'Arms'), gs('legs', 'Legs')],
    guest.morphs.length > 0 && cap(`Sliders in this file (${guest.morphs.length})`), guest.morphs.slice(0, 200).map(m => slider(m, () => G.morphs[m] || 0, v => (G.morphs[m] = v), 'x')), guest.rigged && el('div.row', {}, el('div.t', {}, el('b', {}, 'T-pose'), el('small', {}, 'Off shows the pose it was saved in')), toggle(G.pose.id !== 'rest', () => { G.pose = { id: G.pose.id === 'rest' ? 'tpose' : 'rest', edit: null }; change('x'); render() }, 'T-pose')),
    el('p.note', {}, 'Clothes fit any model: see Outfit. Hair, skin and tattoos work on the built-in guy only.')].flat(3) },
  wear: () => PANELS.wear(), cloth: () => PANELS.cloth(),
  parts: () => [slider('Looser clothes', () => G.loose || 0, v => (G.loose = v), 'x'),
    !guest.rigged && [cap('How the arms are held'), chips([['', 'Work it out'], ['out', 'Straight out'], ['angled', 'Angled'], ['down', 'By the sides']], () => G.stance || '', v => { G.stance = v; done('x') }), el('p.note', {}, 'Change this if sleeves land in the wrong place.')],
    cap('What the model is made of'), el('p.note', {}, 'Switch off clothes it came with before you dress it.'),
    guest.meshes.map((m, i) => { const on = !G.off?.includes(i); return el('div.row', {}, el('div.t', {}, el('b', {}, (m.name || 'Part ' + (i + 1)).replace(/[_-]+/g, ' ')), el('small', {}, m.geometry.attributes.position.count.toLocaleString() + ' points')), toggle(on, () => { G.off = on ? [...(G.off || []), i] : G.off.filter(x => x !== i); done('x').then(render) }, m.name || 'Part ' + (i + 1))) })].flat(3),
  library: () => (guest.rigged ? [cap('Pose library'), el('div.grid', {}, tile('As saved', '', G.pose.id === 'rest', () => { G.pose = { id: 'rest', edit: null }; change('x').then(() => frame()); render() }), Object.entries(POSES).filter(([, p]) => !p.hidden).map(([id, p]) => tile(p.label, thumb('pose-' + id), G.pose.id === id && !G.pose.edit, () => { G.pose = { id, edit: null }; change('x').then(() => frame()); render() }))), el('div.btns', {}, el('button.btn', { html: icon('flip') + 'Mirror', onclick: () => { if (G.pose.id === 'rest') return; G.pose.edit = mirror(G.pose.edit || expand(G.pose.id)); change('x') } }), el('button.btn' + (bones ? '.go' : ''), { html: icon('bone') + (bones ? 'Done moving' : 'Move joints'), onclick: () => { bones = !bones; if (bones && G.pose.id === 'rest') { G.pose = { id: 'stand', edit: null }; change('x') } render() } }))] : el('p.note', {}, 'This model has no skeleton I can read, so it can’t be posed.')),
  scene: () => el('p.note', {}, 'Furniture is sized for the built-in guy. Your model stands in the studio.'), light: () => PANELS.light(), out: () => PANELS.out(),
}

// ------------------------------------------------------------------ start
async function start() {
  const bar = $('#boot .bar i')
  try {
    stage = new Stage($('#stage')); $('#stage').append($('#overlay')); drawView()
    const [geo, list] = await Promise.all([loadGeo('assets/geo.bin', p => (bar.style.width = 8 + p * 72 + '%')), fetch('assets/sliders.json').then(r => r.json())]); sliders = list
    C = new Character(geo, stage); C.warn = toast; window.keggers = { get S() { return S }, C, stage, go, change, STARTERS, begin, POSES, GARMENTS, BEARDS }
    wire(); await loadWardrobe().catch(() => {}); await loadLibrary().catch(() => {}); const had = await store.get('kv', 'current').catch(() => null); S = normalise(had || { ...clone(STARTERS[0].s), name: STARTERS[0].name }); lastSnap = JSON.stringify(S)
    C.prep = { tpose: true, bare: true }; await C.skin.restore(S.paint); await loadInk(); bar.style.width = '92%'; await C.apply(S, 'all'); inkRedraw(); bar.style.width = '100%'
    await go('model'); $('#boot').classList.add('gone'); setTimeout(() => $('#boot').remove(), 500)
  } catch (e) { console.error(e); $('#boot p').textContent = /WebGL/i.test(e.message) ? 'This browser can’t show 3D. Try the latest Safari or Chrome.' : 'Couldn’t start: ' + e.message + '. Check your connection and reload.' }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {})
}
start()
