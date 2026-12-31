import assert from 'node:assert/strict';
import test from 'node:test';
import { indexGoals, practicesFor, annualSummary, calendarDates } from '../goals.js';

const goal = {
  id: 'g',
  started_on: '2024-01-01',
  due_date: '2024-01-14',
  weekdays: [1, 2, 3, 4, 5],
  start_time: '07:00:00',
  minutes: 30,
  target_minutes: 300,
};
const today = '2024-01-08';
const entries = [
  { goal_id: 'g', day: '2024-01-01', status: 'completed', actual_minutes: 40 },
  { goal_id: 'g', day: '2024-01-02', status: 'missed', actual_minutes: 0 },
  { goal_id: 'g', day: '2024-01-04', status: 'completed', actual_minutes: 50 },
  { goal_id: 'g', day: '2024-01-05', status: 'skipped', actual_minutes: 0 },
  { goal_id: 'g', day: today, status: 'completed', actual_minutes: 30 },
];

test('tiempo invertido, semana y prácticas anteriores', () => {
  const [g] = indexGoals([goal], entries, today);
  assert.equal(g.total, 120);
  assert.equal(g.week, 30);
  assert.equal(practicesFor([g], '2024-01-03', today).length, 0);
  assert.equal(practicesFor([g], '2024-01-09', today)[0].status, 'pending');
  g.finished_on = today;
  assert.equal(practicesFor([g], '2024-01-09', today).length, 0);
  assert.equal(practicesFor([g], today, today)[0].actual_minutes, 30);
});

test('panorama bisiesto, descanso y días sin evidencia', () => {
  const [g] = indexGoals([goal], entries, today);
  const days = calendarDates('2024');
  assert.equal(days.length, 366);
  const result = annualSummary(days, today, g.records, g);
  assert.equal(result.percent, 75);
  assert.equal(result.streak, 2);
  assert.equal(result.missing, 1);
  assert.equal(result.minutes, 120);
  assert.deepEqual(result.states.slice(0, 9), [
    'completed',
    'missed',
    'missing',
    'completed',
    'skipped',
    'rest',
    'rest',
    'completed',
    'future',
  ]);
  const empty = annualSummary(days, today, new Map());
  assert.equal(empty.percent, null);
  assert.equal(empty.missed, 0);
});

test('varias actividades suman en un día y la revisión nunca cierra la meta', () => {
  const [g] = indexGoals(
    [{ ...goal, weekdays: null, due_date: '2024-01-07' }],
    [],
    today,
    [
      { ...entries[0], activity_id: 'a' },
      { ...entries[4], activity_id: 'a' },
      { ...entries[4], activity_id: 'b' },
      { ...entries[4], activity_id: 'c', status: 'pending' },
    ],
    [{ goal_id: 'g', day: '2024-01-07', reflection: 'Avancé' }],
  );
  assert.equal(g.total, 100);
  assert.equal(g.daily.size, 2);
  assert.equal(g.week, 60);
  assert.equal(g.reviews[0].minutes, 40);
  assert.equal(practicesFor([g], today, today).length, 0);
});
