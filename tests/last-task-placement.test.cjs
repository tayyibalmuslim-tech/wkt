const { JSDOM } = require('jsdom'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'),
  dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), {
    url: 'https://test.local',
    runScripts: 'outside-only',
  }),
  w = dom.window;
w.structuredClone = structuredClone;
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
w.confirm = () => true;
const errors = [];
dom.virtualConsole.on('jsdomError', (e) => errors.push(e.message));
w.addEventListener('error', (e) => errors.push(e.error));
w.eval(
  [
    'vendor/adhan.js',
    'calendar.js',
    'categories.js',
    'slots.js',
    'task-engine.js',
    'dashboard.js',
    'projects.js',
    'tafsir-default.js',
    'app.js',
  ]
    .map((f) => fs.readFileSync(path.join(root, f), 'utf8'))
    .join('\n') + '\nwindow.placeRun=code=>eval(code)',
);
const run = w.placeRun,
  $ = (s) => w.document.querySelector(s),
  submit = () =>
    $('#plannerForm').dispatchEvent(
      new w.Event('submit', { bubbles: true, cancelable: true }),
    ),
  checkedPeriods = () =>
    [...w.document.querySelectorAll('#plannerForm [name=taskPeriods]')]
      .filter((b) => b.checked)
      .map((b) => +b.value),
  setPeriods = (list) => {
    w.document
      .querySelectorAll('#plannerForm [name=taskPeriods]')
      .forEach((b) => (b.checked = list.includes(+b.value)));
    $('#plannerForm [data-no-period]').checked = !list.length;
  },
  create = (name, day, periods) => {
    run('openPlannerEditor()');
    const f = $('#plannerForm').elements;
    f.taskName.value = name;
    if (day !== undefined) f.taskDate.value = day;
    if (periods) setPeriods(periods);
    submit();
    assert.equal($('#plannerError').textContent, '');
  };
try {
  run(
    `state.sunsetDays={};state.repeat=[];state.projects=[];state.taskInbox=[];localStorage.removeItem(LAST_TASK_PLACEMENT_KEY);view='dashboard';prayer=0;render();`,
  );
  const today = run('date'),
    later = run('addDate(date,3)');

  // With nothing remembered, a new task opens on the current day and period.
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.taskDate.value, today);
  assert.deepEqual(checkedPeriods(), [0]);
  run("$('#closePlanner').click()");

  // The next new task opens on the day and periods of the last one created.
  create('الأولى', later, [3, 1]);
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.taskDate.value, later);
  assert.deepEqual(checkedPeriods().sort(), [1, 3]);
  run("$('#closePlanner').click()");

  // Accepting the defaults keeps the same placement for the saved task.
  create('الثانية');
  const second = run(
    `JSON.stringify(allTasksOn('${later}').find(t=>t.name==='الثانية'))`,
  );
  assert.ok(second, 'second task saved on the remembered day');
  assert.deepEqual(JSON.parse(second).prayers.sort(), [1, 3]);

  // Subtasks follow the last placement too.
  run(
    `openPlannerEditor(null, allTasksOn('${later}').find(t=>t.name==='الأولى'))`,
  );
  assert.equal($('#plannerForm').elements.taskDate.value, later);
  assert.deepEqual(checkedPeriods().sort(), [1, 3]);
  run("$('#closePlanner').click()");

  // "No day" and "no period" are remembered as well.
  create('بدون يوم', '', []);
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.taskDate.value, '');
  assert.deepEqual(checkedPeriods(), []);
  assert.equal($('#plannerForm [data-no-period]').checked, true);
  run("$('#closePlanner').click()");

  // Editing an existing task does not change what new tasks open on.
  create('مرجع', today, [4]);
  run(`openPlannerEditor(allTasksOn('${today}').find(t=>t.name==='مرجع'))`);
  let f = $('#plannerForm').elements;
  f.taskDate.value = later;
  setPeriods([2]);
  submit();
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.taskDate.value, today);
  assert.deepEqual(checkedPeriods(), [4]);
  run("$('#closePlanner').click()");

  // Cancelling a new task remembers nothing.
  run('openPlannerEditor()');
  f = $('#plannerForm').elements;
  f.taskDate.value = later;
  run("$('#closePlanner').click()");
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.taskDate.value, today);
  run("$('#closePlanner').click()");

  // Corrupt saved data falls back to the current day and period.
  run(`localStorage.setItem(LAST_TASK_PLACEMENT_KEY,'{"date":"x","prayers":[9]}')`);
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.taskDate.value, today);
  assert.deepEqual(checkedPeriods(), [0]);
  run("$('#closePlanner').click()");
  run(`localStorage.setItem(LAST_TASK_PLACEMENT_KEY,'not json')`);
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.taskDate.value, today);
  run("$('#closePlanner').click()");

  // The remembered placement stays on the device, outside synced data.
  assert.equal(run('JSON.stringify(state).includes(LAST_TASK_PLACEMENT_KEY)'), false);
  run('validate(state)');

  assert.deepEqual(errors, []);
  console.log(
    'PASS: new tasks and subtasks open on the last created task day/periods, including no day/no period; edits and cancels ignored; corrupt data falls back; not synced',
  );
} finally {
  w.close();
}
