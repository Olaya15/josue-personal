"""Metas y panorama con cuentas ficticias y respuestas simuladas de PostgREST."""
from browser import login, mock_backend, navigate, fits, expect, sync_playwright
from pathlib import Path
import json

def exercise(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    backend = mock_backend(context)
    backend.goals_enabled = False
    backend.tables.update(ascenso_goals=[], ascenso_entries=[])
    page = context.new_page()
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    login(page)
    navigate(page, "goals")
    expect(page.locator('#goalsPage')).to_contain_text('habilitar las metas')
    page.click('.focusHero button')
    expect(page.locator('#yearPage')).to_contain_text('Todavía no hay registros')
    backend.goals_enabled = True
    navigate(page, 'goals')
    page.click('#refresh')
    expect(page.locator('#addGoal')).to_be_visible()
    for state, name in [('active','Conversar 30 minutos'), ('queued','Presentar el examen')]:
        page.click('#addGoal')
        page.select_option('#goalArea','LANGUAGES')
        page.fill('#goalTitle',name)
        page.fill('#goalActivity','Practicar inglés')
        page.fill('#goalHours','50')
        page.select_option('#goalStage',state)
        page.locator('#goalDays input:not(:checked)').evaluate_all('(items)=>items.forEach(i=>i.click())')
        page.click('#saveGoal')
        expect(page.locator('.goalCard')).to_contain_text(name)
        fits(page)
    navigate(page, 'today')
    expect(page.locator('#tasks')).to_contain_text('Conversar 30 minutos')
    page.click('#tasks .check')
    page.fill('#actualMinutes','65')
    backend.fail_next=('POST','ascenso_entries')
    page.click('#savePractice')
    expect(page.locator('#practiceError')).to_be_visible()
    page.click('#savePractice')
    expect(page.locator('#tasks')).to_contain_text('1 h 5 min')
    page.click('#tasks .practiceLink')
    page.fill('#actualMinutes','25')
    page.click('#savePractice')
    expect(page.locator('#tasks')).to_contain_text('25 min')
    assert len(backend.tables['ascenso_entries'])==1
    page.reload()
    navigate(page, 'goals')
    expect(page.locator('.goalCard')).to_contain_text('25 min')
    page.click('#goalsPage .focusHero button')
    expect(page.locator('.annualCard')).to_contain_text('100%')
    fits(page)
    page.click('.yearChoice button')
    page.select_option('#practiceStatus','skipped')
    page.click('#savePractice')
    expect(page.locator('.annualCard .areaPercent')).to_have_text('—')
    page.set_viewport_size({"width": 320, "height": 680})
    fits(page)
    navigate(page, 'goals')
    page.click('.goalControls .practiceLink')
    expect(page.locator('.goalCard')).to_contain_text('Presentar el examen')
    page.click('.goalControls button')
    expect(page.locator('.goalControls')).to_contain_text('Completar meta')
    navigate(page, 'journal')
    with page.expect_download() as info:
        page.locator('#export').click()
    export = json.loads(Path(info.value.path()).read_text())
    assert len(export['ascenso_goals'])==2
    assert export['ascenso_entries'][0]['actual_minutes']==0
    page.click('#logout')
    expect(page.locator('#goalsPage')).to_be_empty()
    expect(page.locator('#yearPage')).to_be_empty()
    assert not errors, errors
    context.close()
    print('OK · ciclo de metas, correcciones, fallos de red, panorama, respaldo y salida')

if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path='/usr/bin/chromium')
        exercise(browser)
        browser.close()
