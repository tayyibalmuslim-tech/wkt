const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), {
  url: 'https://test.local', runScripts: 'outside-only',
});
const w = dom.window, errors = [];
w.structuredClone = structuredClone;
w.setInterval = () => 0;
w.confirm = () => true;
w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
w.HTMLDialogElement.prototype.close = function () { this.open = false; };
w.addEventListener('error', (event) => errors.push(event.error));
w.eval(['vendor/adhan.js', 'calendar.js', 'categories.js', 'slots.js',
  'task-engine.js', 'dashboard.js', 'projects.js', 'tafsir-default.js', 'app.js']
  .map((file) => fs.readFileSync(path.join(root, file), 'utf8')).join('\n') +
  '\nwindow.run = source => eval(source);');
const run = w.run, $ = (s) => w.document.querySelector(s);
const $$ = (s) => [...w.document.querySelectorAll(s)];
const submit = () => $('#plannerForm').dispatchEvent(new w.Event('submit', { cancelable: true }));
const input = (el, value) => { el.value = value; el.dispatchEvent(new w.Event('input')); };
const row = (id) => $$('.task-row').find((card) => card.dataset.taskId === id);
const own = (card, s) => [...card.querySelectorAll(s)].filter((el) => el.closest('.task-row') === card);
const tick = (box) => { box.checked = !box.checked; box.dispatchEvent(new w.Event('change', { bubbles: true })); };
const stored = (id, key = '') => JSON.parse(run(`JSON.stringify(findTask('${id}','${key}'))`));

run(`state.taskInbox=[{id:'parent',name:'Parent',expectedSlots:4,projectIds:['p'],projectId:'p'},
  {id:'child',name:'Child',parentId:'parent',parentDate:'',expectedSlots:4}];
  state.projects=[{id:'p',name:'Project'}];
  state.sunsetDays={};state.repeat=[];state.starterIntroPending=false;
  view='dashboard';plannerTab='inbox';render();`);
assert.ok(row('parent'), 'parent row is listed');
assert.equal(own(row('parent'), '[data-checklist-toggle]').length, 0, 'no counter without items');

// Main tasks get a checklist in the editor, stored only once it has items.
run("openPlannerEditor(findTask('parent',''))");
assert.ok($('#plannerForm .task-checklist'), 'main task editor shows the checklist');
submit();
assert.equal(stored('parent').checklist, undefined, 'empty list is not stored');
run("openPlannerEditor(findTask('parent',''))");
for (const text of ['Buy bottles', 'Print labels', 'Pack']) {
  input($('[data-checklist-new]'), text);
  $('[data-checklist-add]').click();
}
submit();
assert.deepEqual(stored('parent').checklist.map((i) => i.text), ['Buy bottles', 'Print labels', 'Pack']);

// The row shows a compact counter; the panel is built only when opened.
let card = row('parent');
let toggle = own(card, '[data-checklist-toggle]')[0];
assert.ok(toggle, 'row shows checklist counter');
assert.equal(toggle.textContent.trim(), '0/3');
assert.equal(toggle.getAttribute('aria-expanded'), 'false');
const panel = own(card, '.task-row-checklist')[0];
assert.equal(panel.hidden, true);
assert.equal(panel.children.length, 0, 'closed panel is not rendered');
toggle.click();
assert.equal(toggle.getAttribute('aria-expanded'), 'true');
assert.equal(panel.hidden, false);
assert.equal(own(card, '[data-checklist-item]').length, 3);

// Ticking saves in place without re-rendering the list or touching the outcome.
const heading = own(card, '.task-row-heading')[0];
tick(own(card, '[data-checklist-item]')[0]);
assert.equal(row('parent'), card, 'row node kept');
assert.equal(own(card, '.task-row-heading')[0], heading);
assert.equal(stored('parent').checklist[0].done, true);
assert.equal(toggle.textContent.trim(), '1/3');
assert.ok(own(card, '.task-row-checklist-item')[0].classList.contains('is-done'));
assert.equal(run("outcome(findTask('parent',''))"), 'pending', 'outcome unchanged');
assert.equal(run("completedSlots(findTask('parent',''))"), 0, 'slots unchanged');
assert.deepEqual(JSON.parse(run("localStorage.getItem('waqti-v1')")).taskInbox
  .find((t) => t.id === 'parent').checklist[0].done, true, 'persisted');
tick(own(card, '[data-checklist-item]')[0]);
assert.equal(stored('parent').checklist[0].done, false, 'unticking works');
own(card, '[data-checklist-item]').forEach(tick);
assert.equal(toggle.textContent.trim(), '3/3');
assert.ok(toggle.classList.contains('is-complete'));

// Open state survives a full render; the editor sees inline ticks.
run('render()');
card = row('parent');
toggle = own(card, '[data-checklist-toggle]')[0];
assert.equal(toggle.getAttribute('aria-expanded'), 'true');
assert.equal(own(card, '[data-checklist-item]').filter((b) => b.checked).length, 3);
run("openPlannerEditor(findTask('parent',''))");
assert.equal($$('.task-checklist-row input[type=checkbox]').filter((b) => b.checked).length, 3);
$('#closePlanner').click();

// Subtasks tick inline too, inside an expanded family.
run(`findTask('child','').checklist=[{id:'a',text:'Step A',done:false}];save();render();`);
card = row('parent');
own(card, '[data-task-toggle]')[0].click();
const child = row('child');
assert.ok(child, 'child row rendered');
own(child, '[data-checklist-toggle]')[0].click();
tick(own(child, '[data-checklist-item]')[0]);
assert.equal(stored('child').checklist[0].done, true);
assert.equal(own(child, '[data-checklist-summary]')[0].textContent, '1/1');
assert.equal(own(row('parent'), '[data-checklist-summary]')[0].textContent, '3/3', 'parent counter separate');

// A stale list rolls the box back and explains.
run(`findTask('child','').checklist=[];`);
tick(own(child, '[data-checklist-item]')[0]);
assert.equal(own(child, '[data-checklist-item]')[0].checked, true, 'rolled back');
assert.match($('#toast').textContent, /قائمة التحقق/);
run(`findTask('child','').checklist=[{id:'a',text:'Step A',done:true}];save();`);

// Clearing every item in the editor removes the list and the counter.
run("openPlannerEditor(findTask('parent',''))");
$$('.task-checklist-row button').forEach((b) => b.click());
submit();
assert.deepEqual(stored('parent').checklist, []);
run('render()');
assert.equal(own(row('parent'), '[data-checklist-toggle]').length, 0);

// Dated tasks store ticks on their own day record.
run(`const t=findTask('child','');savePlannedTask(t,{...t,date,prayers:[]});
  view='day';render();`);
const dated = $$('.task-row').find((c) => c.dataset.taskId === 'child' && c.dataset.taskDate);
assert.ok(dated, 'dated child rendered on day view');
own(dated, '[data-checklist-toggle]')[0].click();
tick(own(dated, '[data-checklist-item]')[0]);
assert.equal(run("findTask('child',date).checklist[0].done"), false);

// Recurring occurrences are read copies: no inline list until detached.
run(`state.repeat=[{id:'r',name:'Daily',days:[0,1,2,3,4,5,6],prayer:0,prayers:[0],
  checklist:[{id:'z',text:'Z',done:false}]}];render();`);
const recurring = $$('.task-row').find((c) => c.dataset.taskId === 'r' && c.dataset.rowMode !== 'series');
assert.ok(recurring, 'recurring occurrence rendered');
assert.equal(own(recurring, '[data-checklist-toggle]').length, 0, 'no inline list on series copies');
run('validate(state)');
assert.deepEqual(errors, []);
dom.window.close();
console.log('PASS: inline checklists for main and sub tasks, lazy panel, in-place ticks, persistence, stale rollback and recurring safety');
