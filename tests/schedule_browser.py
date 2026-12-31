"""Comprueba un fin de semana y un lunes sin abrir en un contexto simulado."""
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
                    active=True,weekdays=[1,2,3,4,5],goal_id=None)
    plan = dict(user_id=backend.user_id,ref='a',kind='activities',day='2027-01-01',plan=activity)
    backend.tables.update(ascenso_goals=[],ascenso_entries=[],ascenso_reviews=[],ascenso_plans=[plan],activities=[activity])
    login(page)
    expect(page.locator('#tasks .check')).to_be_visible()
    navigate(page,'year')
    expect(page.locator('.heatmap .rest')).to_have_count(2)
    expect(page.locator('.heatmap .missed')).to_have_count(2)
    expect(page.locator('.heatmap .pending')).to_have_count(1)
    page.fill('.yearChoice input','2027-01-04')
    page.click('.yearChoice button')
    expect(page.locator('#tasks')).to_contain_text('Sin cumplir')
    expect(page.get_by_text('Descanso extra')).to_have_count(0)
    page.click('#tasks .check')
    expect(page.locator('#tasks')).to_contain_text('Completada')
    fits(page)
    navigate(page,'year')
    expect(page.locator('.heatmap .completed')).to_have_count(1)
    expect(page.locator('.heatmap .missed')).to_have_count(1)
    browser.close()
    print('OK · descansos, fecha sin abrir, corrección y panorama')
