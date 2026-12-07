'use strict';

const KEY = 'vocab.v1';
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

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(words));
    return true;
  } catch {
    toast('저장 공간이 부족해 저장하지 못했습니다.');
    return false;
  }
}

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; }
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const norm = (s) => s.trim().toLowerCase();
const sameEntry = (a, b) => norm(a.word) === norm(b.word) && norm(a.meaning) === norm(b.meaning);
const byId = (id) => words.find((w) => w.id === id);

let words = load();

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

/* ---------- 단어 목록 ---------- */

function renderList() {
  const q = norm($('#search').value);
  const items = words
    .filter((w) => !q || w.word.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q))
    .sort((a, b) => (b.created || 0) - (a.created || 0));

  $('#word-list').replaceChildren(...items.map(wordCard));

  const empty = $('#list-empty');
  empty.hidden = items.length > 0;
  if (!items.length) {
    empty.textContent = words.length
      ? '검색 결과가 없습니다.'
      : '아직 단어가 없습니다. 아래 "단어 추가" 버튼으로 첫 단어를 넣어 보세요.';
  }
  renderCount();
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
    const before = { word: target.word, meaning: target.meaning };
    Object.assign(target, entry);
    if (!save()) { Object.assign(target, before); return; }
    $('#dlg-word').close();
    toast('수정했습니다.');
  } else {
    words.push({ id: uid(), ...entry, created: Date.now() });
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
  if (!save()) { words = before; return; }
  $('#dlg-word').close();
  renderList();
  toast('삭제했습니다.');
}

/* ---------- 시험 ---------- */

const test = { active: false, queue: [], idx: 0, dir: 'w2m', results: [] };

function showTestPanel(name) {
  for (const p of ['setup', 'run', 'done']) $('#test-' + p).hidden = p !== name;
}

function renderTestSetup() {
  if (test.active) return;
  if (!$('#test-done').hidden) return;
  showTestPanel('setup');
  $('#test-setup-msg').textContent = words.length
    ? `등록한 단어 ${words.length}개를 무작위 순서로 시험합니다.`
    : '먼저 단어 탭에서 단어를 추가하세요.';
  $('#test-start').disabled = words.length === 0;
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
  localStorage.setItem(PREFS_KEY, JSON.stringify({ dir }));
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
  const ids = new Set(words.map((w) => w.id));
  for (const item of incoming) {
    if (!isWord(item)) { skipped++; continue; }
    const entry = {
      id: typeof item.id === 'string' && !ids.has(item.id) ? item.id : uid(),
      word: item.word.trim(),
      meaning: item.meaning.trim(),
      created: Number(item.created) || Date.now(),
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
  words = [];
  if (!save()) { words = before; return; }
  resetTest();
  renderCount();
  toast('모든 단어를 삭제했습니다.');
}

/* ---------- 시작 ---------- */

function init() {
  const saved = document.querySelector(`input[name="dir"][value="${loadPrefs().dir}"]`);
  if (saved) saved.checked = true;

  $('#search').addEventListener('input', renderList);
  $('#search-orb').addEventListener('click', () => $('#search').focus());
  $('#fab').addEventListener('click', () => openWordDialog());

  $('#word-form').addEventListener('submit', submitWord);
  $('#btn-cancel').addEventListener('click', () => $('#dlg-word').close());
  $('#btn-delete').addEventListener('click', deleteWord);

  $('#test-start').addEventListener('click', () => startTest(words.map((w) => w.id)));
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

  window.addEventListener('hashchange', route);
  route();

  // 브라우저가 저장 공간을 임의로 비우지 않도록 요청한다.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();
