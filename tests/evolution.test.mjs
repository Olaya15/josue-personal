import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze } from '../stats.js';
import { buildDay } from '../domain.js';

test('Evolución separa tiempo, cumplimiento, descansos y sesiones futuras', () => {
  const now = { day: '2027-01-04', time: '11:00' };
  const goal = { area: 'BODY', id: 'g', title: 'Fuerza', finished_on: now.day };
  const item = {
    title: 'Ejercicio',
    linked: goal,
    activity_id: 'a',
    start_time: '09:00',
    end_time: '10:00',
    actual_minutes: 35,
    status: 'completed',
  };
  const day = buildDay(now.day, [], [], now, [
    item,
    { ...item, status: 'pending', start_time: '15:00' },
    { ...item, status: 'missed' },
  ]);
  const result = analyze([day], now, [goal]);
  assert.equal(result.minutes, 35);
  assert.equal(result.percent, 50);
  assert.equal(result.active, 1);
  assert.equal(result.finished, 1);
  assert.equal(result.byTime[1].total, 2);
  assert.equal(result.distribution[0].plan, 120);
  assert.equal(result.habits[0].dates.size, 1);
});

test('la puntualidad solo compara inicios reales con horarios conocidos', () => {
  const now = { day: '2027-01-04', time: '22:00' };
  const session = { status: 'completed', title: 'Leer', start_time: '09:00', actual_minutes: 35 };
  const day = buildDay(now.day, [], [], now, [
    session,
    { ...session, real_start: '09:00' },
    { ...session, real_start: '11:00' },
  ]);
  const stats = analyze([day], now, []);
  assert.equal(stats.dedicated, 70);
  assert.equal(stats.measured, 2);
  assert.equal(stats.punctual, 1);
  assert.equal(stats.percent, 100);
});
