import type { GameAtlases } from '../core/atlas.ts';
import type { PrivateTasks, TaskCategory } from '../core/schema.ts';
import { TASK_LIBRARY } from '../data/catalog.ts';
import { normalizeCustomTaskTitle, type TaskDefinition } from '../systems/tasks.ts';
import { el } from './domSafe.ts';

export interface TaskDrawerCallbacks {
  onClose: () => void;
  onCompleteTask: (task: TaskDefinition) => void;
  onToggleStruggling: (nextVal: boolean) => void;
  onAddCustomTask: (title: string, category: TaskCategory) => void;
  onDeleteCustomTask: (id: string) => void;
}

const CATEGORIES: TaskCategory[] = ['Self-Care', 'Movement', 'Mind', 'Space'];

export function renderTaskDrawer(
  atlases: GameAtlases,
  privateTasks: PrivateTasks,
  callbacks: TaskDrawerCallbacks
): HTMLElement {
  let activeCategory: TaskCategory | 'All' = 'All';
  let showAddForm = false;

  const backdrop = el('div', {
    className: 'drawer-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tasks drawer' },
  });

  const body = el('div', { className: 'drawer-body' });
  const listWrap = el('div', { className: 'card-col' });
  const addFormWrap = el('div', { className: 'card-col', attrs: { style: 'display: none' } });

  const toggleAddBtn = el('button', {
    className: 'px-btn px-btn-primary px-btn-compact',
    text: '+ Add',
    attrs: { type: 'button', 'data-testid': 'toggle-add-task-btn' },
  });
  toggleAddBtn.addEventListener('click', () => {
    showAddForm = !showAddForm;
    addFormWrap.style.display = showAddForm ? 'flex' : 'none';
    toggleAddBtn.textContent = showAddForm ? 'Hide' : '+ Add';
  });

  const closeBtn = el('button', {
    className: 'px-btn px-btn-compact',
    text: 'Close',
    attrs: { type: 'button' },
  });
  closeBtn.addEventListener('click', callbacks.onClose);

  // Compact toggleable custom task creator (device-local private)
  const titleInput = el('input', {
    className: 'px-input',
    attrs: {
      type: 'text',
      maxlength: '80',
      placeholder: 'Add a private task (stays on device)...',
      'aria-label': 'New private task title',
    },
  });
  const catSelect = el('select', {
    className: 'px-select',
    attrs: { 'aria-label': 'Task category' },
    children: CATEGORIES.map((c) => el('option', { text: c, attrs: { value: c } })),
  });
  const submitAddBtn = el('button', {
    className: 'px-btn px-btn-primary',
    text: 'Add',
    attrs: { type: 'button' },
  });
  submitAddBtn.addEventListener('click', () => {
    const clean = normalizeCustomTaskTitle(titleInput.value);
    if (!clean) return;
    callbacks.onAddCustomTask(clean, catSelect.value as TaskCategory);
    titleInput.value = '';
  });
  addFormWrap.appendChild(
    el('div', {
      className: 'card-row',
      children: [titleInput, catSelect, submitAddBtn],
    })
  );

  // Struggling Today banner
  const strugglingBtn = el('button', {
    className: privateTasks.strugglingToday ? 'px-btn px-btn-accent' : 'px-btn',
    text: privateTasks.strugglingToday ? 'Gentle Pace ON' : 'Struggling Today',
    attrs: { type: 'button', 'aria-pressed': String(privateTasks.strugglingToday) },
  });
  strugglingBtn.addEventListener('click', () =>
    callbacks.onToggleStruggling(!privateTasks.strugglingToday)
  );
  const strugglingBanner = el('div', {
    className: 'banner-soft',
    children: [
      el('div', {
        className: 'card-col',
        children: [
          el('strong', {
            text: privateTasks.strugglingToday
              ? 'Soft Pace Active (+1 bonus coin)'
              : 'Low-energy day?',
          }),
          el('span', {
            className: 'muted-note',
            text: 'Every task gives a surprise coin reward (2–6 coins). Zero guilt.',
          }),
        ],
      }),
      strugglingBtn,
    ],
  });

  // Category filter chips
  const filterRow = el('div', { className: 'chip-row' });
  const renderFilters = (): void => {
    filterRow.replaceChildren();
    (['All', ...CATEGORIES] as const).forEach((cat) => {
      const btn = el('button', {
        className: activeCategory === cat ? 'px-btn px-btn-blue' : 'px-btn',
        text: cat,
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        activeCategory = cat;
        renderFilters();
        renderTaskList();
      });
      filterRow.appendChild(btn);
    });
  };

  const renderTaskList = (): void => {
    listWrap.replaceChildren();
    const combined: TaskDefinition[] = [
      ...privateTasks.customTasks.map((t) => ({ ...t, isCustom: true })),
      ...TASK_LIBRARY,
    ];
    const filtered =
      activeCategory === 'All'
        ? combined
        : combined.filter((t) => t.category === activeCategory);

    for (const task of filtered) {
      const doneBtn = el('button', {
        className: 'px-btn px-btn-primary',
        attrs: { type: 'button', 'data-testid': `complete-task-${task.id}` },
        children: [atlases.createIconCanvas('icon_coin', 1), el('span', { text: 'Done' })],
      });
      doneBtn.addEventListener('click', () => callbacks.onCompleteTask(task));

      const actions: HTMLElement[] = [doneBtn];
      if (task.isCustom) {
        const delBtn = el('button', {
          className: 'px-btn px-btn-danger',
          text: 'Del',
          attrs: { type: 'button', 'aria-label': `Delete ${task.title}` },
        });
        delBtn.addEventListener('click', () => callbacks.onDeleteCustomTask(task.id));
        actions.push(delBtn);
      }

      listWrap.appendChild(
        el('div', {
          className: 'card-row',
          children: [
            el('div', {
              className: 'card-col',
              children: [
                el('strong', { text: task.title }),
                el('span', {
                  className: 'muted-note',
                  text: task.isCustom ? `${task.category} · Private` : task.category,
                }),
              ],
            }),
            el('div', { className: 'chip-row', children: actions }),
          ],
        })
      );
    }
  };

  renderFilters();
  renderTaskList();

  body.append(addFormWrap, strugglingBanner, filterRow, listWrap);

  const header = el('div', {
    className: 'drawer-header',
    children: [
      el('div', {
        className: 'hud-group',
        children: [
          atlases.createIconCanvas('icon_tasks', 2),
          el('h2', { className: 'drawer-title', text: 'Tasks' }),
          toggleAddBtn,
        ],
      }),
      closeBtn,
    ],
  });

  const sheet = el('div', { className: 'drawer-sheet', children: [header, body] });
  backdrop.appendChild(sheet);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) callbacks.onClose();
  });

  return backdrop;
}
