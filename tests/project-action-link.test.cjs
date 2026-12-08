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
    .join('\n') + '\nwindow.linkRun=code=>eval(code)',
);
const run = w.linkRun,
  $ = (s) => w.document.querySelector(s),
  submit = (form) =>
    form.dispatchEvent(
      new w.Event('submit', { bubbles: true, cancelable: true }),
    ),
  pickAction = (form, id) => {
    form.querySelector('[data-task-action-trigger]').click();
    $(`#taskActionPicker [data-action-choice="${id}"]`).click();
  };
try {
  const [a1, a2] = run('state.actions.slice(0,2).map(a=>a.id)');
  run(
    `state.sunsetDays={};state.repeat=[];state.projects=[];state.taskInbox=[];view='projects';selectedProject='';render();`,
  );

  // New project linked to an action.
  $('#newProject').click();
  let form = $('#projectForm');
  form.elements.projectName.value = 'مشروع مرتبط';
  assert.equal(form.elements.applyActionToTasks, undefined);
  pickAction(form, a1);
  submit(form);
  const projectId = run('state.projects[0].id');
  assert.equal(run('state.projects[0].actionId'), a1);
  assert.match(
    $('.project-action-chip').textContent,
    new RegExp(run(`state.actions.find(a=>a.id==='${a1}').name`)),
  );

  // A task added inside the project inherits the project's action.
  $('#newProjectTask').click();
  form = $('#plannerForm');
  assert.equal(form.elements.actionId.value, a1);
  form.elements.taskName.value = 'مهمة من المشروع';
  form.elements.taskDate.value = '';
  submit(form);
  assert.equal($('#plannerError').textContent, '');
  const mainId = run(
    `state.taskInbox.find(t=>t.name==='مهمة من المشروع').id`,
  );
  assert.equal(
    run(`state.taskInbox.find(t=>t.id==='${mainId}').actionId`),
    a1,
  );

  // Subtasks of a project task get the same link too.
  run(
    `openPlannerEditor(null, state.taskInbox.find(t=>t.id==='${mainId}'))`,
  );
  form = $('#plannerForm');
  assert.equal(form.elements.actionId.value, a1);
  form.elements.taskName.value = 'فرعية';
  submit(form);
  assert.equal(
    run(`state.taskInbox.find(t=>t.name==='فرعية').actionId`),
    a1,
  );

  // The user can still choose another action for one task.
  $('#newProjectTask').click();
  form = $('#plannerForm');
  pickAction(form, a2);
  form.elements.taskName.value = 'استثناء';
  form.elements.taskDate.value = '';
  submit(form);
  assert.equal(
    run(`state.taskInbox.find(t=>t.name==='استثناء').actionId`),
    a2,
  );

  // Tasks outside projects keep no default action.
  run('openPlannerEditor()');
  assert.equal($('#plannerForm').elements.actionId.value, '');
  $('#closePlanner').click();

  // Changing the project's action and applying it to existing tasks.
  $('#editProject').click();
  form = $('#projectForm');
  assert.ok(form.elements.applyActionToTasks);
  pickAction(form, a2);
  form.elements.applyActionToTasks.checked = true;
  submit(form);
  assert.equal($('#projectError').textContent, '');
  assert.equal(run('state.projects[0].actionId'), a2);
  assert.deepEqual(
    run(
      `state.taskInbox.filter(t=>taskInProject(t,'${projectId}',progressEntries())).map(t=>t.actionId)`,
    ),
    [a2, a2, a2],
  );

  // Removing the link keeps tasks as they are unless asked.
  $('#editProject').click();
  form = $('#projectForm');
  pickAction(form, '');
  submit(form);
  assert.equal(run(`'actionId' in state.projects[0]`), false);
  assert.equal($('.project-action-chip'), null);
  assert.equal(
    run(`state.taskInbox.find(t=>t.id==='${mainId}').actionId`),
    a2,
  );
  $('#newProjectTask').click();
  assert.equal($('#plannerForm').elements.actionId.value, '');
  $('#closePlanner').click();

  // A deleted action is not passed on to new tasks.
  run(`state.projects[0].actionId='gone';render()`);
  assert.match($('.project-action-chip').textContent, /محذوف/);
  $('#newProjectTask').click();
  assert.equal($('#plannerForm').elements.actionId.value, '');
  $('#closePlanner').click();

  // Validation accepts the field and rejects bad types.
  run('validateProjects(state)');
  assert.throws(() =>
    run(`validateProjects({projects:[{id:'x',name:'x',actionId:5}]})`),
  );

  assert.deepEqual(errors, []);
  console.log(
    'PASS: project action link, inheritance for new tasks and subtasks, per-task override, apply to existing tasks, unlink and deleted action',
  );
} finally {
  w.close();
}
