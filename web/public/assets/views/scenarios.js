import { h, mount, toast, actionButton, field, modal } from '../dom.js';
import { previewActions } from '../scenario-preview.js';
import { scenarioLocal } from '../scenario-local.js';
import { get, post, put, del } from '../api.js';
import { store } from '../store.js';
import { can, homeLabel, homeSelect, sharedMode } from '../access.js';
import { deviceProps, relativeTime, errorMessage } from '../format.js';

const OP_LABELS = { gt: 'больше', gte: 'не меньше', lt: 'меньше', lte: 'не больше', eq: 'равно', ne: 'не равно', changed: 'изменилось' };
const STATES = { lost: 'нет связи', ready: 'в сети', alert: 'тревога', sleeping: 'спит' };
const LEVELS = { info: 'обычное', warning: 'внимание', alert: 'тревога' };
const CRON_PRESETS = [
  ['0 7 * * *', 'каждый день в 7:00'],
  ['0 8 * * 1-5', 'по будням в 8:00'],
  ['0 22 * * *', 'каждый вечер в 22:00'],
  ['0 * * * *', 'каждый час'],
  ['*/15 * * * *', 'каждые 15 минут'],
];
const browserTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } })();

// ---------- описание сценария словами ----------
// дом редактируемого сценария: в нём выбираются устройства
let editorHome = null;

const devName = (id) => store.devices.get(id)?.name || 'удалённое устройство';
const fmtDuration = (sec) => (sec % 3600 === 0 ? `${sec / 3600} ч` : sec % 60 === 0 ? `${sec / 60} мин` : `${sec} с`);
const DAY_NAMES = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const fmtVal = (v) => (v === true ? 'вкл' : v === false ? 'выкл' : String(v));

export function describeTrigger(t) {
  if (!t) return '';
  if (t.type === 'property') {
    if (t.op === 'changed') return `когда ${devName(t.device_id)} · ${t.property} изменилось`;
    return `когда ${devName(t.device_id)} · ${t.property} ${OP_LABELS[t.op]} ${fmtVal(t.value)}`
      + (t.for_sec ? ` дольше ${fmtDuration(t.for_sec)}` : '')
      + (t.hysteresis ? ` (гистерезис ${t.hysteresis})` : '');
  }
  if (t.type === 'stale') return `когда от ${devName(t.device_id)}${t.property ? ` · ${t.property}` : ''} нет данных ${t.minutes} мин`;
  if (t.type === 'state') return `когда ${devName(t.device_id)}: ${STATES[t.state] || t.state}`;
  if (t.type === 'schedule') {
    const preset = CRON_PRESETS.find(([c]) => c === t.cron);
    return `по расписанию: ${preset ? preset[1] : t.cron}`;
  }
  return 'только вручную';
}

// ---------- список ----------
export function renderScenarios(root) {
  const list = h('div', { class: 'list' });
  const load = async () => {
    try {
      const { scenarios } = await get('/api/scenarios');
      if (scenarios.length === 0) {
        mount(root.querySelector('.list-host'), h('div', { class: 'empty' },
          h('h2', null, 'Сценариев пока нет'),
          h('p', null, 'Сценарий выполняет действия сам: например, включает вентилятор, когда в теплице жарче 30 °C, или присылает уведомление, если датчик пропал из сети.'),
          h('a', { class: 'btn btn-primary', href: '#/scenarios/new' }, 'Создать сценарий')));
        return;
      }
      mount(list, ...scenarios.map((s) => {
        const toggle = h('button', {
          class: `switch${s.enabled ? ' is-on' : ''}`, type: 'button', role: 'switch', 'aria-checked': String(s.enabled),
          'aria-label': `${s.name}: ${s.enabled ? 'выключить' : 'включить'}`,
        }, h('span', { class: 'switch-knob' }));
        toggle.addEventListener('click', async () => {
          toggle.disabled = true;
          try {
            await put(`/api/scenarios/${s.id}`, { ...s, enabled: !s.enabled });
            await load();
          } catch (e) { toast(errorMessage(e), 'error'); toggle.disabled = false; }
        });
        const editable = can(s, 'admin');
        const prefs = scenarioLocal(localStorage, store.me?.id);
        const favorite = prefs.favorites().includes(s.id);
        return h('div', { class: 'list-row' },
          editable ? toggle : h('span', { class: `state ${s.enabled ? 'state-ok' : ''}` }, h('span', { class: 'state-dot', 'aria-hidden': 'true' }), s.enabled ? 'вкл' : 'выкл'),
          h('div', null,
            h('a', { class: 'title', href: `#/scenarios/${s.id}` }, s.name),
            sharedMode() ? h('div', { class: 'list-sub' }, homeLabel(s.owner_id)) : null,
            h('div', { class: 'list-sub' }, describeTrigger(s.trigger),
              s.last_run_at ? ` · запускался ${relativeTime(s.last_run_at)}` : ''),
            s.last_error ? h('div', { class: 'list-error' }, s.last_error) : null),
          s.trigger.type === 'manual' && can(s, 'control') ? h('button', { class:'btn btn-small', type:'button', 'aria-label':'Быстрый сценарий', 'aria-pressed':String(favorite), onclick:() => { try { prefs.toggle(s.id); load(); } catch(e) { toast(e.message,'error'); } } }, favorite ? '★' : '☆') : null,
          (s.trigger.type === 'manual' || s.enabled) && can(s, 'control')
            ? actionButton('Запустить', async () => {
              try { await post(`/api/scenarios/${s.id}/run`); toast(`«${s.name}» запущен`); } catch (e) { toast(errorMessage(e), 'error'); }
            }, 'btn btn-small') : h('span'));
      }));
    } catch (e) {
      mount(list, h('p', { class: 'form-error' }, errorMessage(e)));
    }
  };
  mount(root,
    h('header', { class: 'page-head' }, h('h1', null, 'Сценарии'),
      h('a', { class: 'btn btn-primary', href: '#/scenarios/new' }, 'Создать сценарий')),
    h('div', { class: 'list-host' }, list));
  load();
  return () => {};
}

// ---------- редактор ----------
function deviceSelect(value, onChange, filter = () => true) {
  const devices = [...store.devices.values()].filter((d) => filter(d) && (!editorHome || d.owner_id === editorHome)).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const sel = h('select', { 'aria-label': 'Устройство' },
    h('option', { value: '' }, '— устройство —'),
    ...devices.map((d) => h('option', { value: d.id, selected: d.id === value }, d.name)));
  sel.value = value || '';
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function propSelect(deviceId, value, onChange, onlySettable = false) {
  const d = store.devices.get(deviceId);
  const props = d ? deviceProps(d).filter((p) => !onlySettable || p.settable) : [];
  if (props.length === 0) {
    const inp = h('input', { value: value || '', placeholder: 'свойство', 'aria-label': 'Свойство', maxlength: 32 });
    inp.addEventListener('change', () => onChange(inp.value.trim()));
    return inp;
  }
  const sel = h('select', { 'aria-label': 'Свойство' },
    h('option', { value: '' }, '— свойство —'),
    ...props.map((p) => h('option', { value: p.name, selected: p.name === value }, p.unit ? `${p.name}, ${p.unit}` : p.name)));
  sel.value = value || '';
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

// ---------- журнал запусков ----------
const RUN_STATUS = { ok: ['выполнен', 'ok'], error: ['ошибка', 'bad'], skipped: ['пропущен', 'muted'] };
const CAUSE_KIND = { property: 'значение', state: 'состояние', schedule: 'расписание', manual: 'вручную', stale: 'нет данных' };
const STEP_LABELS = { set: 'установить', notify: 'уведомить', delay: 'пауза' };

function runsPanel(id) {
  const list = h('div', { class: 'runs' });
  const load = async () => {
    try {
      const { runs } = await get(`/api/scenarios/${id}/runs?limit=50`);
      if (runs.length === 0) { mount(list, h('p', { class: 'muted' }, 'Сценарий ещё не запускался.')); return; }
      mount(list, ...runs.map((r) => {
        const [label, tone] = RUN_STATUS[r.status] || [r.status, 'muted'];
        const c = r.cause || {};
        const cause = [CAUSE_KIND[c.kind] || c.kind,
          c.device_name || c.device_id ? `${c.device_name || c.device_id}${c.property ? ` · ${c.property}` : ''}` : null,
          c.value !== undefined && c.kind !== 'schedule' && c.kind !== 'stale' ? `= ${c.value}` : null,
          c.kind === 'stale' ? `${c.value} мин` : null].filter(Boolean).join(' ');
        return h('article', { class: 'run' },
          h('div', { class: 'run-head' },
            h('span', { class: `state state-${tone}` }, h('span', { class: 'state-dot', 'aria-hidden': 'true' }), label),
            h('time', { datetime: r.started_at, title: new Date(r.started_at).toLocaleString('ru-RU') }, relativeTime(r.started_at)),
            h('span', { class: 'muted' }, cause)),
          r.status === 'skipped' ? h('p', { class: 'muted' }, r.error) : null,
          r.steps?.length ? h('ol', { class: 'run-steps' }, ...r.steps.map((st) => h('li', { class: st.ok ? '' : 'is-failed' },
            `${STEP_LABELS[st.type] || st.type}: ${st.info}`, st.ok ? null : h('span', { class: 'form-error' }, ` — ${st.error}`)))) : null);
      }));
    } catch (e) { mount(list, h('p', { class: 'form-error' }, errorMessage(e))); }
  };
  load();
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Журнал запусков'), actionButton('Обновить', load, 'btn btn-small')),
    h('p', { class: 'muted' }, 'Последние 200 событий. Пропуски (условия не выполнены, пауза) пишутся не чаще раза в минуту.'),
    list);
}

function propSpec(deviceId, prop) {
  const d = store.devices.get(deviceId);
  return (d ? deviceProps(d).find((p) => p.name === prop) : null) || { type: null, enum: null };
}

function valueInput({ type, enum: options }, value, onChange) {
  if (options) {
    const sel = h('select', { 'aria-label': 'Значение' }, ...options.map((v) => h('option', { value: v }, v)));
    sel.value = options.includes(String(value)) ? String(value) : options[0];
    onChange(sel.value);
    sel.addEventListener('change', () => onChange(sel.value));
    return sel;
  }
  if (type === 'boolean') {
    const sel = h('select', { 'aria-label': 'Значение' },
      h('option', { value: 'true' }, 'вкл'), h('option', { value: 'false' }, 'выкл'));
    sel.value = value === false || value === 'false' ? 'false' : 'true';
    onChange(sel.value === 'true');
    sel.addEventListener('change', () => onChange(sel.value === 'true'));
    return sel;
  }
  const num = type === 'integer' || type === 'float';
  const inp = h('input', { type: num ? 'number' : 'text', step: type === 'integer' ? 1 : 'any', value: value ?? '', placeholder: 'значение', 'aria-label': 'Значение', maxlength: 256 });
  const read = () => {
    const raw = inp.value.trim();
    if (num) return raw === '' ? undefined : Number(raw);
    // для неизвестного типа: число, если похоже
    if (!type && raw !== '' && Number.isFinite(Number(raw))) return Number(raw);
    return raw;
  };
  inp.addEventListener('input', () => onChange(read()));
  return inp;
}

function comparisonRow(c, rerender, { allowChanged }) {
  const ops = Object.entries(OP_LABELS).filter(([k]) => allowChanged || k !== 'changed');
  const opSel = h('select', { 'aria-label': 'Условие' }, ...ops.map(([k, l]) => h('option', { value: k }, l)));
  opSel.value = c.op || 'gt';
  c.op = opSel.value;
  opSel.addEventListener('change', () => { c.op = opSel.value; rerender(); });
  return h('div', { class: 'rule-fields' },
    deviceSelect(c.device_id, (v) => { c.device_id = v; c.property = ''; rerender(); }),
    propSelect(c.device_id, c.property, (v) => { c.property = v; rerender(); }),
    opSel,
    c.op === 'changed' ? null : valueInput(propSpec(c.device_id, c.property), c.value, (v) => { c.value = v; }));
}

export function renderScenarioEditor(root, { id }) {
  const isNew = id === 'new';
  const drafts = scenarioLocal(sessionStorage, store.me?.id);
  editorHome = store.me?.id || null;
  const homeSel = isNew ? homeSelect('admin') : null;
  if (homeSel) {
    homeSel.value = editorHome;
    homeSel.addEventListener('change', () => {
      editorHome = homeSel.value;
      // устройства другого дома в сценарии не годятся — начинаем с чистого
      s.trigger = { type: s.trigger.type === 'schedule' || s.trigger.type === 'manual' ? s.trigger.type : 'property', ...(s.trigger.type === 'schedule' ? { cron: s.trigger.cron, tz: s.trigger.tz } : {}), op: 'gt' };
      s.conditions = [];
      s.actions = [{ type: 'set' }];
      drawAll();
    });
  }
  const readOnlyNote = h('p', { class: 'role-note', hidden: true }, 'У вас доступ только на просмотр этого сценария.');
  const buttons = h('div', { class: 'row-actions' });
  let s = {
    name: '', enabled: true, cooldown_sec: 0, condition_mode: 'all',
    trigger: { type: 'property', op: 'gt' },
    conditions: [],
    actions: [{ type: 'set' }],
  };

  const triggerHost = h('div', { class: 'stack' });
  const condHost = h('div', { class: 'stack' });
  const actionHost = h('div', { class: 'stack' });
  const nameInput = h('input', { maxlength: 100, required: true, placeholder: 'Например, «Проветрить теплицу»' });
  const cooldown = h('input', { type: 'number', min: 0, max: 86400, step: 1, value: '0' });
  const error = h('p', { class: 'form-error', role: 'alert' });

  const drawTrigger = () => {
    const t = s.trigger;
    const typeSel = h('select', { 'aria-label': 'Тип запуска' },
      h('option', { value: 'property' }, 'Значение свойства'),
      h('option', { value: 'state' }, 'Состояние устройства'),
      h('option', { value: 'stale' }, 'Нет данных'),
      h('option', { value: 'schedule' }, 'Расписание'),
      h('option', { value: 'manual' }, 'Только вручную'));
    typeSel.value = t.type;
    typeSel.addEventListener('change', () => {
      s.trigger = { type: typeSel.value, ...(typeSel.value === 'property' ? { op: 'gt' } : {}),
        ...(typeSel.value === 'state' ? { state: 'lost' } : {}),
        ...(typeSel.value === 'stale' ? { minutes: 30 } : {}),
        ...(typeSel.value === 'schedule' ? { cron: '0 7 * * *', tz: browserTz } : {}) };
      drawTrigger();
    });

    let body = null;
    if (t.type === 'property') {
      const threshold = ['gt', 'gte', 'lt', 'lte'].includes(t.op);
      const forIn = h('input', { type: 'number', min: 0, max: 1440, step: 1, value: t.for_sec ? Math.round(t.for_sec / 60) : '', placeholder: '0', 'aria-label': 'Минут подряд', style: { width: '7em' } });
      forIn.addEventListener('input', () => { const m = Number(forIn.value); t.for_sec = m > 0 ? Math.round(m * 60) : undefined; });
      const hyst = h('input', { type: 'number', min: 0, step: 'any', value: t.hysteresis ?? '', placeholder: '0', 'aria-label': 'Гистерезис', style: { width: '7em' } });
      hyst.addEventListener('input', () => { const v = Number(hyst.value); t.hysteresis = hyst.value.trim() && v > 0 ? v : undefined; });
      if (!threshold) { delete t.hysteresis; }
      if (t.op === 'changed') { delete t.for_sec; }
      body = h('div', { class: 'stack' },
        comparisonRow(t, drawTrigger, { allowChanged: true }),
        t.op === 'changed' ? null : h('div', { class: 'rule-fields' },
          h('span', null, 'держится дольше'), forIn, h('span', null, 'мин'),
          threshold ? h('span', null, ' · гистерезис') : null, threshold ? hyst : null),
        t.op === 'changed' ? null : h('p', { class: 'field-hint' },
          'Дольше N минут — чтобы кратковременный скачок не запускал сценарий. Гистерезис — повторный запуск только после того, как значение отойдёт от порога на эту величину (порог 30 и гистерезис 2: снова сработает, когда упадёт ниже 28 и опять превысит 30).'));
    }
    if (t.type === 'stale') {
      const min = h('input', { type: 'number', min: 1, max: 10080, step: 1, value: t.minutes ?? 30, 'aria-label': 'Минут', style: { width: '7em' } });
      min.addEventListener('input', () => { t.minutes = Math.round(Number(min.value)) || undefined; });
      const props = () => {
        const d = store.devices.get(t.device_id);
        const sel = h('select', { 'aria-label': 'Свойство' }, h('option', { value: '' }, 'любые данные'),
          ...(d ? deviceProps(d) : []).map((p) => h('option', { value: p.name }, p.name)));
        sel.value = t.property || '';
        sel.addEventListener('change', () => { t.property = sel.value || undefined; });
        return sel;
      };
      body = h('div', { class: 'stack' },
        h('div', { class: 'rule-fields' }, h('span', null, 'от'), deviceSelect(t.device_id, (v) => { t.device_id = v; t.property = undefined; drawTrigger(); }), props(),
          h('span', null, 'нет данных'), min, h('span', null, 'мин')),
        h('p', { class: 'field-hint' }, 'Срабатывает один раз; снова — после того, как данные появятся и опять пропадут. Удобно для датчиков на батарейках, которые «тихо» разрядились.'));
    }
    if (t.type === 'state') {
      const st = h('select', { 'aria-label': 'Состояние' }, ...Object.entries(STATES).map(([k, l]) => h('option', { value: k }, l)));
      st.value = t.state || 'lost';
      st.addEventListener('change', () => { t.state = st.value; });
      body = h('div', { class: 'rule-fields' }, deviceSelect(t.device_id, (v) => { t.device_id = v; }), h('span', null, 'перешло в'), st);
    }
    if (t.type === 'schedule') {
      const cron = h('input', { value: t.cron || '', 'aria-label': 'Cron', placeholder: 'мин час день месяц день_недели', style: { fontFamily: 'var(--mono)' } });
      cron.addEventListener('input', () => { t.cron = cron.value.trim(); });
      const preset = h('select', { 'aria-label': 'Готовое расписание' },
        h('option', { value: '' }, 'готовые варианты…'), ...CRON_PRESETS.map(([c, l]) => h('option', { value: c }, l)));
      preset.addEventListener('change', () => { if (preset.value) { t.cron = preset.value; cron.value = preset.value; } });
      const tz = h('input', { value: t.tz || browserTz, 'aria-label': 'Часовой пояс' });
      tz.addEventListener('input', () => { t.tz = tz.value.trim(); });
      body = h('div', { class: 'stack' },
        h('div', { class: 'rule-fields' }, cron, preset),
        field('Часовой пояс', tz, 'Формат cron: минута, час, день месяца, месяц, день недели (0 или 7 — воскресенье).'));
    }
    if (t.type === 'manual') body = h('p', { class: 'muted' }, 'Сценарий выполняется только по кнопке «Запустить».');
    mount(triggerHost, h('div', { class: 'rule' }, h('div', { class: 'rule-fields' }, typeSel), body));
  };

  const conditionBody = (c) => {
    const type = c.type || 'property';
    if (type === 'state') {
      const st = h('select', { 'aria-label': 'Состояние' }, ...Object.entries(STATES).map(([k, l]) => h('option', { value: k }, l)));
      st.value = c.state || 'ready';
      c.state = st.value;
      st.addEventListener('change', () => { c.state = st.value; });
      const neg = h('select', { 'aria-label': 'Есть или нет' }, h('option', { value: '' }, 'в состоянии'), h('option', { value: '1' }, 'не в состоянии'));
      neg.value = c.negate ? '1' : '';
      neg.addEventListener('change', () => { c.negate = neg.value === '1' || undefined; });
      return h('div', { class: 'rule-fields' }, deviceSelect(c.device_id, (v) => { c.device_id = v; }), neg, st);
    }
    if (type === 'time') {
      const from = h('input', { type: 'time', value: c.from || '22:00', 'aria-label': 'С' });
      const to = h('input', { type: 'time', value: c.to || '07:00', 'aria-label': 'До' });
      c.from = from.value; c.to = to.value;
      from.addEventListener('input', () => { c.from = from.value; });
      to.addEventListener('input', () => { c.to = to.value; });
      c.tz = c.tz || browserTz;
      const days = h('div', { class: 'days', role: 'group', 'aria-label': 'Дни недели' },
        ...[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const on = !c.days || c.days.includes(d);
          const b = h('button', { type: 'button', class: `day${on ? ' is-on' : ''}`, 'aria-pressed': String(on) }, DAY_NAMES[d]);
          b.addEventListener('click', () => {
            const cur = c.days ? [...c.days] : [0, 1, 2, 3, 4, 5, 6];
            const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d];
            c.days = next.length === 7 || next.length === 0 ? undefined : next;
            drawConditions();
          });
          return b;
        }));
      return h('div', { class: 'rule-fields' }, h('span', null, 'время с'), from, h('span', null, 'до'), to, days);
    }
    return comparisonRow(c, drawConditions, { allowChanged: false });
  };

  const drawConditions = () => {
    const mode = h('select', { 'aria-label': 'Как сочетать условия' },
      h('option', { value: 'all' }, 'все условия'), h('option', { value: 'any' }, 'хотя бы одно'));
    mode.value = s.condition_mode || 'all';
    mode.addEventListener('change', () => { s.condition_mode = mode.value; drawConditions(); });
    const joiner = (s.condition_mode || 'all') === 'any' ? 'или' : 'и';
    mount(condHost,
      s.conditions.length > 1 ? h('div', { class: 'rule-fields' }, h('span', null, 'Запускать, если выполнены'), mode) : null,
      ...s.conditions.map((c, i) => {
        const typeSel = h('select', { 'aria-label': 'Вид условия' },
          h('option', { value: 'property' }, 'значение'), h('option', { value: 'state' }, 'состояние'), h('option', { value: 'time' }, 'время'));
        typeSel.value = c.type || 'property';
        typeSel.addEventListener('change', () => {
          s.conditions[i] = typeSel.value === 'property' ? { type: 'property', op: 'eq' } : { type: typeSel.value };
          drawConditions();
        });
        return h('div', { class: 'rule' },
          h('div', { class: 'rule-head' }, h('span', { class: 'rule-title' }, i === 0 ? 'при условии' : joiner), typeSel,
            h('button', { class: 'btn btn-small', type: 'button', onclick: () => { s.conditions.splice(i, 1); drawConditions(); } }, 'Убрать')),
          conditionBody(c));
      }),
      s.conditions.length < 10
        ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => { s.conditions.push({ type: 'property', op: 'eq' }); drawConditions(); } }, 'Добавить условие')
        : null);
  };

  const drawActions = () => {
    mount(actionHost,
      ...s.actions.map((a, i) => {
        const typeSel = h('select', { 'aria-label': 'Действие' },
          h('option', { value: 'set' }, 'Установить свойство'),
          h('option', { value: 'notify' }, 'Уведомить'),
          h('option', { value: 'delay' }, 'Пауза'));
        typeSel.value = a.type;
        typeSel.addEventListener('change', () => { s.actions[i] = { type: typeSel.value, ...(typeSel.value === 'notify' ? { level: 'info' } : {}) }; drawActions(); });
        let fields = null;
        if (a.type === 'set') {
          fields = [
            deviceSelect(a.device_id, (v) => { a.device_id = v; a.property = ''; drawActions(); }),
            propSelect(a.device_id, a.property, (v) => { a.property = v; drawActions(); }, true),
            valueInput(propSpec(a.device_id, a.property), a.value, (v) => { a.value = v; }),
          ];
        }
        if (a.type === 'notify') {
          const msg = h('input', { value: a.message || '', maxlength: 500, placeholder: 'Текст, можно {device}, {property}, {value}', style: { flex: '1 1 260px' }, 'aria-label': 'Текст уведомления' });
          msg.addEventListener('input', () => { a.message = msg.value; });
          const lvl = h('select', { 'aria-label': 'Важность' }, ...Object.entries(LEVELS).map(([k, l]) => h('option', { value: k }, l)));
          lvl.value = a.level || 'info';
          lvl.addEventListener('change', () => { a.level = lvl.value; });
          fields = [msg, lvl];
        }
        if (a.type === 'delay') {
          const sec = h('input', { type: 'number', min: 1, max: 3600, value: a.seconds ?? 60, 'aria-label': 'Секунды' });
          a.seconds = Number(sec.value);
          sec.addEventListener('input', () => { a.seconds = Number(sec.value); });
          fields = [sec, h('span', null, 'секунд')];
        }
        return h('div', { class: 'rule' },
          h('div', { class: 'rule-head' }, h('span', { class: 'rule-title' }, `Шаг ${i + 1}`),
            s.actions.length > 1
              ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => { s.actions.splice(i, 1); drawActions(); } }, 'Убрать')
              : null),
          h('div', { class: 'rule-fields' }, typeSel, ...(fields || [])));
      }),
      s.actions.length < 10
        ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => { s.actions.push({ type: 'set' }); drawActions(); } }, 'Добавить действие')
        : null);
  };

  const save = async () => {
    error.textContent = '';
    const preview = previewActions(s.actions, store.devices);
    if (preview.errors.length) { error.textContent = preview.errors.join('. '); return; }
    s.name = nameInput.value.trim();
    s.cooldown_sec = Number(cooldown.value) || 0;
    try {
      const saved = isNew ? await post('/api/scenarios', { ...s, ...(homeSel ? { home: editorHome } : {}) }) : await put(`/api/scenarios/${id}`, s);
      try { drafts.clearDraft(id); } catch { /* storage may be unavailable */ }
      toast('Сценарий сохранён');
      location.hash = `#/scenarios/${saved.id}`;
      if (!isNew) { s = saved; drawAll(); }
    } catch (e) {
      error.textContent = e.details?.reason ? `${errorMessage(e)}: ${e.details.reason}` : errorMessage(e);
    }
  };

  const remove = async () => {
    if (!confirm(`Удалить сценарий «${s.name}»?`)) return;
    try { await del(`/api/scenarios/${id}`); location.hash = '#/scenarios'; toast('Сценарий удалён'); } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const drawButtons = () => {
    const editable = isNew || can(s, 'admin');
    readOnlyNote.hidden = editable;
    mount(buttons,
      h('button', { class: 'btn', type: 'button', onclick: () => {
        const result = previewActions(s.actions, store.devices);
        modal('Проверка сценария', h('div', { class: 'stack' },
          h('p', null, describeTrigger(s.trigger)),
          ...result.lines.map(line => h('p', null, line)),
          ...result.errors.map(line => h('p', { class: 'form-error' }, line)),
          h('p', { class: 'muted' }, 'Предпросмотр не запускает устройства. Права и значения повторно проверяет сервер.')));
      } }, 'Предпросмотр'),
      editable ? h('button', {class:'btn',type:'button',onclick:()=>{try { drafts.saveDraft(id,{...s,name:nameInput.value,cooldown_sec:Number(cooldown.value)||0,owner_id:editorHome}); toast('Черновик сохранён в этой вкладке'); drawButtons(); } catch { toast('Не удалось сохранить черновик','error'); }}},'Сохранить черновик') : null,
      editable && drafts.draft(id) ? h('button',{class:'btn',type:'button',onclick:()=>{const d=drafts.draft(id);if(!d)return;if(d.owner_id!==editorHome){toast('Черновик относится к другому дому','error');return;}s={...s,...d};drawAll();toast('Черновик восстановлен, устройства не запускались');}},'Восстановить черновик') : null,
      editable ? actionButton('Сохранить сценарий', save, 'btn btn-primary') : null,
      isNew || !can(s, 'control') ? null : actionButton('Запустить сейчас', async () => {
        try { await post(`/api/scenarios/${id}/run`); toast('Запущено'); } catch (e) { toast(errorMessage(e), 'error'); }
      }),
      isNew || !editable ? null : h('button', { class: 'btn btn-danger', type: 'button', onclick: remove }, 'Удалить'));
  };

  const drawAll = () => {
    if (s.owner_id) editorHome = s.owner_id;
    drawButtons();
    nameInput.value = s.name;
    cooldown.value = String(s.cooldown_sec ?? 0);
    drawTrigger();
    drawConditions();
    drawActions();
  };

  mount(root, h('div', { class: 'editor' },
    h('header', { class: 'page-head' },
      h('div', null, h('a', { class: 'back', href: '#/scenarios' }, 'Сценарии'), h('h1', null, isNew ? 'Новый сценарий' : 'Сценарий'))),
    h('section', { class: 'panel' },
      field('Название', nameInput),
      homeSel ? field('Дом', homeSel, 'Сценарий работает с устройствами этого дома') : null,
      h('h2', { class: 'section-title' }, 'Когда запускать'), triggerHost,
      h('h2', { class: 'section-title' }, 'Дополнительные условия'), condHost,
      h('h2', { class: 'section-title' }, 'Что сделать'), actionHost,
      field('Не запускать повторно, секунд', cooldown, '0 — без ограничения. Полезно для уведомлений, чтобы не получать их каждую минуту.'),
      error,
      readOnlyNote,
      buttons),
    isNew ? null : runsPanel(id)));

  if (isNew) drawAll();
  else {
    get(`/api/scenarios/${id}`).then((data) => { s = data; drawAll(); })
      .catch((e) => mount(root, h('div', { class: 'empty' }, h('h2', null, errorMessage(e)), h('a', { class: 'btn', href: '#/scenarios' }, 'К сценариям'))));
  }
  return () => {};
}
