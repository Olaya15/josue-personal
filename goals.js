import { shift, weekday, weekStart } from './domain.js';

export const areas = {
  BODY: ['Cuerpo', 'body', '#8ed6ad'],
  WEALTH: ['Finanzas', 'wealth', '#f1bd83'],
  TECH: ['Tecnología', 'tech', '#b5a5ff'],
  PRESENCE: ['Presencia', 'presence', '#f1b3bd'],
  LANGUAGES: ['Idiomas', 'languages', '#76d4ec'],
  MIND: ['Mente', 'mind', '#ecbc75'],
  DISCIPLINE: ['Disciplina', 'discipline', '#f1a285'],
  'INNER SELF': ['Interior', 'inner', '#9acfc8'],
  ART: ['Arte', 'art', '#e8a3ce'],
};

export function stage(goal) {
  return goal.finished_on ? 'done' : goal.started_on ? 'active' : 'queued';
}

export function indexGoals(goals, entries, today) {
  const index = new Map((goals || []).map((g) => [g.id, { ...g, records: new Map(), total: 0, week: 0 }]));
  const monday = weekStart(today);
  for (const record of entries) {
    const g = index.get(record.goal_id);
    if (!g || record.day > today || record.status === 'pending') continue;
    g.records.set(record.day, record);
    if (record.status === 'completed') {
      g.total += record.actual_minutes;
      if (record.day >= monday) g.week += record.actual_minutes;
    }
  }
  return [...index.values()];
}

export function pace(g, today) {
  const remaining = Math.max(0, g.target_minutes - g.total);
  const days = 1 + (Date.parse(g.due_date) - Date.parse(today)) / 86400000;
  const required = days > 0 ? Math.ceil((remaining * 7) / days) : null;
  const planned = g.minutes * g.weekdays.length;
  return { remaining, required, planned };
}

function covers(g, day) {
  return g.started_on && day >= g.started_on && (!g.finished_on || day <= g.finished_on);
}

// An unrecorded day in the past is never reconstructed as a failed practice.
export function practicesFor(goals, day, today) {
  const items = [];
  for (const goal of goals) {
    const record = goal.records.get(day);
    if (
      !record &&
      (day < today || stage(goal) !== 'active' || !covers(goal, day) || !goal.weekdays.includes(weekday(day)))
    )
      continue;
    items.push({
      goal,
      day,
      activity_id: 'goal/' + goal.id,
      title: goal.activity,
      status: record?.status || 'pending',
      actual_minutes: record?.actual_minutes || 0,
      start_time: goal.start_time.slice(0, 5),
      end_time: null,
      pillars: [goal.area],
    });
  }
  return items;
}

export function calendarDates(year) {
  const days = [];
  for (let d = year + '-01-01'; d.startsWith(year + '-'); d = shift(d, 1)) days.push(d);
  return days;
}

export function calendarState(day, today, records, goal) {
  if (day > today) return 'future';
  const record = records.get(day);
  if (record?.status === 'pending') return day < today ? 'missed' : 'pending';
  if (record) return record.status;
  if (!goal) return 'unknown';
  if (!covers(goal, day)) return 'outside';
  if (!goal.weekdays.includes(weekday(day))) return 'rest';
  return day === today && !goal.finished_on ? 'pending' : 'missing';
}

export function annualSummary(days, today, records, goal) {
  let done = 0,
    missed = 0,
    missing = 0,
    minutes = 0,
    streak = 0,
    best = 0;
  const states = days.map((day) => {
    const state = calendarState(day, today, records, goal);
    if (state === 'completed') {
      done++;
      minutes += records.get(day).actual_minutes || 0;
      streak++;
      best = Math.max(best, streak);
    }
    if (state === 'missed') missed++;
    if (state === 'missing') missing++;
    if (state === 'missed' || state === 'missing') streak = 0;
    return state;
  });
  const percent = done + missed ? Math.round((done * 100) / (done + missed)) : null;
  return { done, missed, missing, minutes, streak, best, percent, states };
}
