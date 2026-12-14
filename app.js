'use strict';

const KEY = 'vocab.v1';
const TOMBS_KEY = 'vocab.tombs';
const SYNC_KEY = 'vocab.sync';
const PREFS_KEY = 'vocab.prefs';
const VIEWS = { list: '단어', test: '시험', settings: '설정' };

const $ = (sel) => document.querySelector(sel);

/* ---------- 저장소 ---------- */

const isWord = (w) => w && typeof w.word === 'string' && typeof w.meaning === 'string' && w.word.trim() && w.meaning.trim();

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('not an array');
    return parsed.filter(isWord);
  } catch {
    // 읽을 수 없는 데이터는 덮어쓰기 전에 따로 보관한다.
    localStorage.setItem(KEY + '.corrupt', raw);
    return [];
  }
}

function loadJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

// fromSync: 동기화로 받은 내용을 저장할 때는 다시 올려 보낼 필요가 없다.
function save(fromSync = false) {
  try {
    localStorage.setItem(KEY, JSON.stringify(words));
    localStorage.setItem(TOMBS_KEY, JSON.stringify(tombs));
  } catch {
    toast('저장 공간이 부족해 저장하지 못했습니다.');
    return false;
  }
  if (!fromSync) scheduleSync();
  return true;
}

const loadPrefs = () => loadJSON(PREFS_KEY, {});

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const norm = (s) => s.trim().toLowerCase();
const sameEntry = (a, b) => norm(a.word) === norm(b.word) && norm(a.meaning) === norm(b.meaning);
const byId = (id) => words.find((w) => w.id === id);

let words = load();
// 삭제 기록. 다른 기기에 "이 단어는 지워졌다"고 알려 주려면 남겨 둬야 한다.
let tombs = loadJSON(TOMBS_KEY, []).filter((t) => t && typeof t.id === 'string');
let syncCfg = loadJSON(SYNC_KEY, {});

/* ---------- 공통 UI ---------- */

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function confirmDialog(message, okLabel) {
  const dlg = $('#dlg-confirm');
  $('#confirm-msg').textContent = message;
  $('#confirm-yes').textContent = okLabel;
  return new Promise((resolve) => {
    const yes = $('#confirm-yes');
    const no = $('#confirm-no');
    const done = (result) => {
      yes.removeEventListener('click', onYes);
      no.removeEventListener('click', onNo);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(result);
    };
    const onYes = () => done(true);
    const onNo = () => done(false);
    const onClose = () => done(false);
    yes.addEventListener('click', onYes);
    no.addEventListener('click', onNo);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    no.focus();
  });
}

const checkedValue = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/* ---------- 화면 전환 ---------- */

function route() {
  const hash = location.hash.slice(1);
  const view = hash in VIEWS ? hash : 'list';
  for (const name of Object.keys(VIEWS)) {
    $('#view-' + name).hidden = name !== view;
  }
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('#view-title').textContent = VIEWS[view];
  $('#fab').hidden = view !== 'list';
  renderCount();
  if (view === 'list') renderList();
  if (view === 'test') renderTestSetup();
}

function renderCount() {
  $('#count-line').textContent = words.length ? `단어 ${words.length}개` : '';
}

/* ---------- 날짜 ---------- */

const pad = (n) => String(n).padStart(2, '0');
// 단어를 저장한 날(이 기기의 시간대 기준)
function dayKey(ts) {
  const d = new Date(ts || 0);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
function dayLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysAgo = Math.round((today - date) / 86400000);
  const md = y === now.getFullYear() ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`;
  if (daysAgo === 0) return `오늘, ${md}`;
  if (daysAgo === 1) return `어제, ${md}`;
  return `${md} ${WEEKDAYS[date.getDay()]}요일`;
}

// 최근 날짜부터, 같은 날 안에서는 최근에 넣은 단어부터
function groupByDay(list) {
  const groups = new Map();
  for (const w of [...list].sort((a, b) => (b.created || 0) - (a.created || 0))) {
    const key = dayKey(w.created);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(w);
  }
  return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

/* ---------- 단어 목록 ---------- */

function renderList() {
  const q = norm($('#search').value);
  const items = words.filter((w) => !q || w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q));

  $('#word-list').replaceChildren(...groupByDay(items).map(([key, list]) => daySection(key, list)));

  const empty = $('#list-empty');
  empty.hidden = items.length > 0;
  if (!items.length) {
    empty.textContent = words.length
      ? '검색 결과가 없습니다.'
      : '아직 단어가 없습니다. 아래 "단어 추가" 버튼으로 첫 단어를 넣어 보세요.';
  }
  renderCount();
}

function daySection(key, list) {
  const label = dayLabel(key);
  const total = words.filter((w) => dayKey(w.created) === key).length;
  const section = el('section', 'day');
  section.setAttribute('aria-label', label);

  const head = el('div', 'day-head');
  const title = el('h2', 'day-title', label);
  // 검색 중이면 "찾은 수 / 그날 전체"로 보여 준다.
  const count = el('span', 'day-count', list.length === total ? `${total}개` : `${list.length} / ${total}개`);
  const button = el('button', 'btn outline day-test', '이 날 시험');
  button.type = 'button';
  button.setAttribute('aria-label', `${label}에 저장한 단어 시험`);
  button.addEventListener('click', () => testDay(key));
  head.append(title, count, button);

  const ul = el('ul', 'word-list');
  ul.append(...list.map(wordCard));
  section.append(head, ul);
  return section;
}

const PASTELS = ['lavender', 'mint', 'peach', 'sky', 'butter', 'pink'];
const pastel = (n) => `var(--p-${PASTELS[n % PASTELS.length]})`;
// 같은 단어는 언제나 같은 색을 받는다.
const hash = (s) => [...s].reduce((sum, ch) => sum + ch.codePointAt(0), 0);

function wordCard(w) {
  const li = el('li', 'word-card');
  const main = el('button', 'word-main');
  main.type = 'button';
  main.setAttribute('aria-label', `${w.word}, ${w.meaning}, 수정`);
  const tile = el('span', 'tile', [...w.word][0].toUpperCase());
  tile.setAttribute('aria-hidden', 'true');
  tile.style.setProperty('--tint', pastel(hash(w.word)));
  const text = el('span', 'text');
  text.append(el('span', 'w', w.word), el('span', 'm', w.meaning));
  main.append(tile, text);
  main.addEventListener('click', () => openWordDialog(w.id));
  li.append(main);
  return li;
}

/* ---------- 단어 추가 / 수정 ---------- */

let editingId = null;

function openWordDialog(id = null) {
  editingId = id;
  const w = id ? byId(id) : null;
  $('#dlg-word-title').textContent = w ? '단어 수정' : '단어 추가';
  $('#in-word').value = w ? w.word : '';
  $('#in-meaning').value = w ? w.meaning : '';
  $('#btn-delete').hidden = !w;
  $('#word-error').hidden = true;
  $('#dlg-word').showModal();
  $('#in-word').focus();
}

function showWordError(msg, field) {
  const err = $('#word-error');
  err.textContent = msg;
  err.hidden = false;
  field.focus();
}

function submitWord(e) {
  e.preventDefault();
  const entry = { word: $('#in-word').value.trim(), meaning: $('#in-meaning').value.trim() };
  if (!entry.word) return showWordError('단어를 입력하세요.', $('#in-word'));
  if (!entry.meaning) return showWordError('뜻을 입력하세요.', $('#in-meaning'));
  if (words.some((w) => w.id !== editingId && sameEntry(w, entry))) {
    return showWordError('같은 단어와 뜻이 이미 있습니다.', $('#in-word'));
  }

  if (editingId) {
    const target = byId(editingId);
    if (!target) { // 편집 중에 다른 기기에서 삭제된 경우
      $('#dlg-word').close();
      return toast('다른 기기에서 삭제된 단어입니다.');
    }
    const before = { word: target.word, meaning: target.meaning, updated: target.updated };
    Object.assign(target, entry, { updated: Date.now() });
    if (!save()) { Object.assign(target, before); return; }
    $('#dlg-word').close();
    toast('수정했습니다.');
  } else {
    const now = Date.now();
    words.push({ id: uid(), ...entry, created: now, updated: now });
    if (!save()) { words.pop(); return; }
    // 여러 단어를 이어서 넣을 수 있게 창을 열어 둔다.
    $('#word-form').reset();
    $('#word-error').hidden = true;
    $('#in-word').focus();
    toast(`"${entry.word}" 추가했습니다.`);
  }
  renderList();
}

async function deleteWord() {
  const w = byId(editingId);
  if (!w) return;
  if (!(await confirmDialog(`"${w.word}" 단어를 삭제할까요?`, '삭제'))) return;
  const before = words;
  words = words.filter((x) => x.id !== w.id);
  tombs.push({ id: w.id, deleted: true, updated: Date.now() });
  if (!save()) { words = before; tombs.pop(); return; }
  $('#dlg-word').close();
  renderList();
  toast('삭제했습니다.');
}

/* ---------- 시험 ---------- */

const test = { active: false, queue: [], idx: 0, dir: 'w2m', results: [] };

function showTestPanel(name) {
  for (const p of ['setup', 'run', 'done']) $('#test-' + p).hidden = p !== name;
}

let preselectDay = null;

function testPool() {
  if (checkedValue('range') !== 'day') return words;
  const key = $('#in-day').value;
  return words.filter((w) => dayKey(w.created) === key);
}

function renderTestSetup() {
  if (test.active) return;
  if (!$('#test-done').hidden) return;
  showTestPanel('setup');

  const select = $('#in-day');
  const groups = groupByDay(words);
  const wanted = preselectDay || select.value;
  preselectDay = null;
  select.replaceChildren(...groups.map(([key, list]) => {
    const option = el('option', null, `${dayLabel(key)} (${list.length}개)`);
    option.value = key;
    return option;
  }));
  if (groups.some(([key]) => key === wanted)) select.value = wanted;

  const byDay = checkedValue('range') === 'day';
  select.hidden = !byDay;
  const n = testPool().length;
  const limit = testLimit();
  const source = byDay ? `${dayLabel(select.value)}에 저장한 단어` : '등록한 단어';
  const msg = $('#test-setup-msg');
  if (!words.length) msg.textContent = '먼저 단어 탭에서 단어를 추가하세요.';
  else if (limit && limit < n) msg.textContent = `${source} ${n}개 중 ${limit}개를 무작위로 뽑아 시험합니다.`;
  else if (limit) msg.textContent = `${source}가 ${n}개뿐이라 ${n}개 모두 무작위 순서로 시험합니다.`;
  else msg.textContent = `${source} ${n}개를 무작위 순서로 시험합니다.`;
  $('#test-start').disabled = n === 0;
}

// "문제 수"에서 고른 개수. "전부"면 0.
function testLimit() {
  const v = checkedValue('count');
  return v === 'all' ? 0 : Number(v);
}

function startSetupTest() {
  const ids = shuffle(testPool().map((w) => w.id));
  const limit = testLimit();
  startTest(limit ? ids.slice(0, limit) : ids);
}

// 단어 탭의 "이 날 시험" 버튼: 그 날짜를 골라 둔 채 시험 탭으로 간다.
async function testDay(key) {
  if (test.active && !(await confirmDialog('진행 중인 시험을 그만두고 이 날짜 단어로 새로 시험할까요?', '새로 시험'))) return;
  test.active = false;
  $('#test-done').hidden = true;
  $('#r-day').checked = true;
  preselectDay = key;
  if (location.hash === '#test') route();
  else location.hash = 'test';
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function startTest(ids) {
  const dir = document.querySelector('input[name="dir"]:checked').value;
  localStorage.setItem(PREFS_KEY, JSON.stringify({ dir, count: checkedValue('count') }));
  const queue = shuffle(ids.filter(byId));
  if (!queue.length) return resetTest();
  Object.assign(test, { active: true, queue, idx: 0, dir, results: [] });
  showTestPanel('run');
  showQuestion();
}

function showQuestion() {
  // 시험 도중 삭제된 단어는 건너뛴다.
  while (test.idx < test.queue.length && !byId(test.queue[test.idx])) test.idx++;
  if (test.idx >= test.queue.length) return finishTest();

  const w = byId(test.queue[test.idx]);
  const w2m = test.dir === 'w2m';
  $('#q-label').textContent = w2m ? '이 단어의 뜻은?' : '이 뜻에 맞는 단어는?';
  $('#q-text').textContent = w2m ? w.word : w.meaning;
  $('#test-progress').textContent = `${test.idx + 1} / ${test.queue.length}`;
  document.querySelector('.q-card').style.setProperty('--tint', pastel(test.idx + 3));
  $('#in-answer').value = '';
  $('#answer-form').hidden = false;
  $('#result').hidden = true;
  $('#in-answer').focus();
}

// 대소문자, 앞뒤 공백과 문장부호 차이는 무시한다.
const clean = (s) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').replace(/^[\s.!?~]+|[\s.!?~]+$/g, '');

// "사과, 사죄"처럼 뜻을 여러 개 적었으면 그중 하나만 맞혀도 정답이다. 괄호 안 설명은 빼도 된다.
function isCorrect(given, correct) {
  const g = clean(given);
  if (!g) return false;
  const accepted = new Set();
  for (const src of [correct, correct.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')]) {
    accepted.add(clean(src));
    for (const part of src.split(/[,;/·]/)) accepted.add(clean(part));
  }
  accepted.delete('');
  return accepted.has(g);
}

function checkAnswer(e) {
  e.preventDefault();
  const w = byId(test.queue[test.idx]);
  if (!w) return showQuestion();
  const given = $('#in-answer').value.trim();
  const correct = test.dir === 'w2m' ? w.meaning : w.word;
  const ok = isCorrect(given, correct);
  test.results.push({ id: w.id, ok, given });

  const box = $('#result');
  box.classList.toggle('ok', ok);
  box.classList.toggle('bad', !ok);
  $('#result-title').textContent = ok ? '정답입니다' : '틀렸습니다';
  $('#result-answer').textContent = `정답: ${correct}`;
  $('#result-given').textContent = given ? `내 답: ${given}` : '답을 입력하지 않았습니다.';
  $('#result-given').hidden = ok;
  $('#btn-override').hidden = ok;
  $('#btn-next').textContent = test.idx === test.queue.length - 1 ? '결과 보기' : '다음';
  $('#answer-form').hidden = true;
  box.hidden = false;
  $('#btn-next').focus();
}

function overrideCorrect() {
  test.results[test.results.length - 1].ok = true;
  const box = $('#result');
  box.classList.replace('bad', 'ok');
  $('#result-title').textContent = '정답으로 처리했습니다';
  $('#btn-override').hidden = true;
  $('#btn-next').focus();
}

function nextQuestion() {
  test.idx++;
  showQuestion();
}

function finishTest() {
  test.active = false;
  const total = test.results.length;
  const right = test.results.filter((r) => r.ok).length;
  const wrong = test.results.filter((r) => !r.ok);
  $('#test-rating').textContent = `${Math.round((right / total) * 100)}점`;
  $('#test-score').textContent = `${total}문제 중 ${right}개 정답`;

  $('#wrong-list').replaceChildren(...wrong.map((r) => {
    const w = byId(r.id);
    const li = el('li');
    li.append(el('span', 'w', w ? w.word : '(삭제된 단어)'), el('span', 'm', w ? w.meaning : ''));
    if (r.given) li.append(el('span', 'given', `내 답: ${r.given}`));
    return li;
  }));
  $('#wrong-wrap').hidden = wrong.length === 0;
  $('#test-retry-wrong').hidden = wrong.length === 0;
  showTestPanel('done');
}

function resetTest() {
  test.active = false;
  $('#test-done').hidden = true;
  renderTestSetup();
}

/* ---------- 백업 ---------- */

async function exportData() {
  if (!words.length) return toast('저장할 단어가 없습니다.');
  const json = JSON.stringify({ app: 'vocab', version: 1, exportedAt: new Date().toISOString(), words }, null, 2);
  const name = `vocab-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([json], name, { type: 'application/json' });

  // 폰과 태블릿에서는 공유 시트로 파일 앱이나 클라우드에 바로 저장할 수 있다.
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('백업 파일을 저장했습니다.');
}

function mergeWords(incoming) {
  let added = 0;
  let skipped = 0;
  const ids = new Set([...words, ...tombs].map((w) => w.id));
  for (const item of incoming) {
    if (!isWord(item)) { skipped++; continue; }
    const entry = {
      id: typeof item.id === 'string' && !ids.has(item.id) ? item.id : uid(),
      word: item.word.trim(),
      meaning: item.meaning.trim(),
      created: Number(item.created) || Date.now(),
      updated: Date.now(),
    };
    if (words.some((w) => sameEntry(w, entry))) { skipped++; continue; }
    words.push(entry);
    ids.add(entry.id);
    added++;
  }
  return { added, skipped };
}

async function importData(file) {
  let incoming;
  try {
    const parsed = JSON.parse(await file.text());
    incoming = Array.isArray(parsed) ? parsed : parsed.words;
    if (!Array.isArray(incoming)) throw new Error('no words');
  } catch {
    return toast('백업 파일을 읽을 수 없습니다.');
  }
  const before = words.slice();
  const { added, skipped } = mergeWords(incoming);
  if (!save()) { words = before; return; }
  renderCount();
  toast(skipped ? `${added}개 가져왔습니다. ${skipped}개는 중복이거나 형식이 맞지 않아 제외했습니다.` : `${added}개 가져왔습니다.`);
}

async function clearAll() {
  if (!words.length) return toast('삭제할 단어가 없습니다.');
  if (!(await confirmDialog(`단어 ${words.length}개를 모두 삭제할까요? 되돌릴 수 없습니다.`, '모두 삭제'))) return;
  const before = words;
  const beforeTombs = tombs;
  const now = Date.now();
  tombs = tombs.concat(words.map((w) => ({ id: w.id, deleted: true, updated: now })));
  words = [];
  if (!save()) { words = before; tombs = beforeTombs; return; }
  resetTest();
  renderCount();
  toast('모든 단어를 삭제했습니다.');
}

/* ---------- 기기 간 동기화 (GitHub Gist) ---------- */

const SYNC_FILE = 'vocab-sync.json';
const GH_API = 'https://api.github.com';
let syncing = false;
let syncQueued = false;
let syncTimer;

const stamp = (r) => r.updated || r.created || 0;

// 같은 id는 더 나중에 바뀐 쪽이 이긴다. 시각이 같으면 삭제가 이긴다.
function mergeRecords(a, b) {
  const map = new Map();
  for (const r of [...a, ...b]) {
    const cur = map.get(r.id);
    if (!cur || stamp(r) > stamp(cur) || (stamp(r) === stamp(cur) && r.deleted && !cur.deleted)) map.set(r.id, r);
  }
  return [...map.values()];
}

// 두 기기에서 같은 단어를 따로 넣었으면 먼저 만든 것만 남긴다.
function dedupe(records) {
  const live = records.filter((r) => !r.deleted).sort((x, y) => (x.created || 0) - (y.created || 0) || (x.id < y.id ? -1 : 1));
  const kept = [];
  const dropped = new Set();
  for (const r of live) {
    if (kept.some((k) => sameEntry(k, r))) dropped.add(r.id);
    else kept.push(r);
  }
  if (!dropped.size) return records;
  const now = Date.now();
  return records.map((r) => (dropped.has(r.id) ? { id: r.id, deleted: true, updated: now } : r));
}

const canonical = (records) => JSON.stringify(
  records
    .map((r) => (r.deleted ? [r.id, 1, stamp(r)] : [r.id, 0, stamp(r), r.word, r.meaning, r.created || 0]))
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
);

const validRecord = (r) => r && typeof r.id === 'string' && (r.deleted === true || isWord(r));
const toRecord = (r) => (r.deleted
  ? { id: r.id, deleted: true, updated: stamp(r) }
  : { id: r.id, word: r.word.trim(), meaning: r.meaning.trim(), created: Number(r.created) || 0, updated: stamp(r) });

const localRecords = () => [...words, ...tombs].map(toRecord);

async function gh(path, options = {}) {
  const res = await fetch(GH_API + path, {
    ...options,
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${syncCfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!res.ok) throw Object.assign(new Error('GitHub ' + res.status), { status: res.status });
  return res.json();
}

const syncPayload = (records) => JSON.stringify({ app: 'vocab', version: 2, records });

async function findOrCreateGist() {
  const list = await gh('/gists?per_page=100');
  const found = list.find((g) => g.files && g.files[SYNC_FILE]);
  if (found) return found.id;
  const created = await gh('/gists', {
    method: 'POST',
    body: JSON.stringify({ description: '내 단어장 동기화 데이터', public: false, files: { [SYNC_FILE]: { content: syncPayload(localRecords()) } } }),
  });
  return created.id;
}

async function readRemote() {
  const gist = await gh('/gists/' + syncCfg.gistId);
  const file = gist.files && gist.files[SYNC_FILE];
  if (!file) return [];
  const text = file.truncated ? await (await fetch(file.raw_url, { cache: 'no-store' })).text() : file.content;
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw Object.assign(new Error('bad remote data'), { status: 'bad' }); }
  if (!parsed || !Array.isArray(parsed.records)) throw Object.assign(new Error('bad remote data'), { status: 'bad' });
  return parsed.records.filter(validRecord).map(toRecord);
}

function saveSyncCfg() {
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(syncCfg)); } catch {}
}

function syncErrorMessage(err) {
  if (err.status === 401 || err.status === 403) return '토큰이 올바르지 않거나 만료됐습니다. 새 토큰으로 다시 연결하세요.';
  if (err.status === 'bad') return '저장된 동기화 데이터를 읽을 수 없습니다.';
  if (err.status) return `GitHub 오류(${err.status})로 동기화하지 못했습니다. 잠시 뒤 다시 시도합니다.`;
  return '인터넷에 연결되지 않았습니다. 연결되면 자동으로 다시 동기화합니다.';
}

// 받아 오기 → 합치기 → 달라진 쪽만 반영. 어느 기기에서 먼저 돌려도 결과가 같다.
async function syncNow() {
  if (!syncCfg.token) return false;
  if (syncing) { syncQueued = true; return false; }
  syncing = true;
  renderSync();
  let ok = false;
  try {
    if (!syncCfg.gistId) {
      syncCfg.gistId = await findOrCreateGist();
      saveSyncCfg();
    }
    const remote = await readRemote();
    const before = canonical(localRecords());
    const merged = dedupe(mergeRecords(localRecords(), remote));
    const after = canonical(merged);
    if (after !== before) {
      words = merged.filter((r) => !r.deleted);
      tombs = merged.filter((r) => r.deleted);
      save(true);
      refreshAfterSync();
    }
    if (after !== canonical(remote)) {
      await gh('/gists/' + syncCfg.gistId, { method: 'PATCH', body: JSON.stringify({ files: { [SYNC_FILE]: { content: syncPayload(merged) } } }) });
    }
    syncCfg.last = Date.now();
    syncCfg.error = '';
    ok = true;
  } catch (err) {
    if (err.status === 404) syncCfg.gistId = ''; // Gist가 지워졌으면 다음 번에 다시 찾거나 만든다.
    syncCfg.error = syncErrorMessage(err);
    syncCfg.authFailed = err.status === 401 || err.status === 403;
  }
  saveSyncCfg();
  syncing = false;
  renderSync();
  if (syncQueued) { syncQueued = false; scheduleSync(0); }
  return ok;
}

function scheduleSync(delay = 1500) {
  if (!syncCfg.token) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, delay);
}

function refreshAfterSync() {
  renderCount();
  if (!$('#view-list').hidden) renderList();
  if (!$('#view-test').hidden) renderTestSetup();
}

function renderSync() {
  const on = !!syncCfg.token;
  $('#sync-off').hidden = on;
  $('#sync-on').hidden = !on;
  const err = $('#sync-error');
  err.hidden = !syncCfg.error;
  err.textContent = syncCfg.error || '';
  if (!on) return;
  const when = syncCfg.last
    ? new Date(syncCfg.last).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
  $('#sync-status').textContent = syncing ? '동기화하는 중입니다.' : when ? `동기화가 켜져 있습니다. 마지막 동기화 ${when}` : '동기화가 켜져 있습니다.';
  $('#btn-sync-now').disabled = syncing;
}

async function connectSync(e) {
  e.preventDefault();
  const token = $('#in-token').value.trim();
  if (!token) {
    syncCfg.error = '토큰을 붙여 넣으세요.';
    return renderSync();
  }
  syncCfg = { token };
  const ok = await syncNow();
  if (!ok && syncCfg.authFailed) {
    // 틀린 토큰은 저장하지 않는다.
    syncCfg = { error: syncCfg.error };
    saveSyncCfg();
    return renderSync();
  }
  $('#in-token').value = '';
  if (ok) toast('동기화를 연결했습니다.');
}

function disconnectSync() {
  clearTimeout(syncTimer);
  syncCfg = {};
  saveSyncCfg();
  renderSync();
  toast('이 기기의 동기화 연결을 해제했습니다. 단어는 그대로 남습니다.');
}

/* ---------- 시작 ---------- */

function init() {
  const prefs = loadPrefs();
  const saved = document.querySelector(`input[name="dir"][value="${prefs.dir}"]`);
  if (saved) saved.checked = true;
  const savedCount = document.querySelector(`input[name="count"][value="${prefs.count}"]`);
  if (savedCount) savedCount.checked = true;

  $('#search').addEventListener('input', renderList);
  $('#search-orb').addEventListener('click', () => $('#search').focus());
  $('#fab').addEventListener('click', () => openWordDialog());

  $('#word-form').addEventListener('submit', submitWord);
  $('#btn-cancel').addEventListener('click', () => $('#dlg-word').close());
  $('#btn-delete').addEventListener('click', deleteWord);

  $('#test-start').addEventListener('click', startSetupTest);
  document.querySelectorAll('input[name="range"], input[name="count"]').forEach((i) => i.addEventListener('change', renderTestSetup));
  $('#in-day').addEventListener('change', renderTestSetup);
  $('#answer-form').addEventListener('submit', checkAnswer);
  $('#btn-override').addEventListener('click', overrideCorrect);
  $('#btn-next').addEventListener('click', nextQuestion);
  $('#test-quit').addEventListener('click', resetTest);
  $('#test-restart').addEventListener('click', resetTest);
  $('#test-retry-wrong').addEventListener('click', () => startTest(test.results.filter((r) => !r.ok).map((r) => r.id)));

  $('#btn-export').addEventListener('click', exportData);
  $('#btn-import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await importData(file);
  });
  $('#btn-clear').addEventListener('click', clearAll);

  $('#sync-form').addEventListener('submit', connectSync);
  $('#btn-sync-now').addEventListener('click', syncNow);
  $('#btn-sync-off').addEventListener('click', disconnectSync);

  window.addEventListener('hashchange', route);
  route();
  renderSync();

  // 앱을 열 때, 다시 화면으로 돌아올 때, 인터넷이 다시 연결될 때, 그리고 켜 둔 동안 1분마다 맞춘다.
  syncNow();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  window.addEventListener('online', syncNow);
  setInterval(() => { if (!document.hidden) syncNow(); }, 60000);

  // 브라우저가 저장 공간을 임의로 비우지 않도록 요청한다.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();
