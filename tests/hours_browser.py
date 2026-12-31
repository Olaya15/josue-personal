"""Prueba de horario real y temporizador en móvil con Supabase simulado."""
from browser import login, mock_backend, navigate, fits, expect, sync_playwright
import datetime

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium')
    context = browser.new_context(service_workers='block', viewport={'width':320,'height':780})
    backend = mock_backend(context)
    backend.goals_enabled = True
    page = context.new_page()
    page.set_default_timeout(8000)
    page.clock.set_fixed_time(datetime.datetime(2027,1,5,18,tzinfo=datetime.timezone.utc))
    activity = dict(id='a',user_id=backend.user_id,title='Lectura',start_time='09:00',end_time='09:30',
                    active=True,weekdays=[1,2,3,4,5],goal_id="g")
    plan = dict(user_id=backend.user_id,ref='a',kind='activities',day='2027-01-01',plan=activity)
    backend.tables.update(ascenso_hours=[],ascenso_goals=[dict(id="g",user_id=backend.user_id,title="Leer",area="MIND",
        started_on="2027-01-01",due_date="2027-12-31",finished_on=None,weekdays=None)],ascenso_entries=[],ascenso_reviews=[],ascenso_plans=[plan],activities=[activity])
    login(page)
    expect(page.locator('#tasks .check')).to_be_visible()
    page.get_by_role('button',name='Reprogramar').click()
    page.fill('#newStart','10:15')
    page.fill('#newEnd','11:00')
    page.click('#hoursForm .primary')
    expect(page.locator('#tasks .time')).to_contain_text('10:15')
    page.get_by_text('▶ Iniciar').click()
    expect(page.locator('#tasks')).to_contain_text('Finalizar')
    page.clock.set_fixed_time(datetime.datetime(2027,1,5,18,35,tzinfo=datetime.timezone.utc))
    page.reload()
    page.get_by_text('■ Finalizar · 35 min').click()
    expect(page.locator('#tasks')).to_contain_text('Real · 12:00 – 12:35')
    page.locator('#tasks .practiceLink').first.click()
    page.fill('#realStart','10:15')
    page.fill('#realEnd','11:45')
    page.click('#savePractice')
    expect(page.locator('#tasks')).to_contain_text('Real · 10:15 – 11:45')
    assert backend.tables['activity_logs'][0]['actual_minutes']==90
    fits(page)
    navigate(page,'goals')
    expect(page.locator('.invested strong').first).to_have_text('1 h 30 min')
    navigate(page,'stats')
    expect(page.locator('#evolution')).to_contain_text('100% a tiempo')
    fits(page)
    browser.close()
    print('OK · horario, temporizador persistente y corrección')
