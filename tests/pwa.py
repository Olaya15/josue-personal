"""Comprueba la instalación local de recursos estáticos, sin sesión ni datos de prueba."""
from urllib.parse import urljoin
from playwright.sync_api import sync_playwright, expect
from browser import BASE_URL

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium')
    context = browser.new_context()
    page = context.new_page()
    page.goto(BASE_URL)
    expect(page.locator("#enter")).to_be_enabled()
    page.wait_for_function("""async () => {
        const registration = await navigator.serviceWorker.getRegistration()
        return registration?.active?.state === 'activated'
    }""", timeout=15000)
    urls = page.evaluate("""async () => {
        const registration = await navigator.serviceWorker.ready
        const keys = (await caches.keys()).filter(key => key.startsWith('josue-system:' + registration.scope + ':'))
        if (keys.length !== 1) throw new Error('Se esperaba una sola caché de la aplicación')
        const cache = await caches.open(keys[0])
        return (await cache.keys()).map(request => request.url)
    }""")
    files = ('', 'index.html', 'style.css?v=51', 'stats.css', 'goals.css?v=60', 'goals.js', 'goal-ui.js', 'horizon.svg?v=24', 'horizon-static.svg', 'mark.svg?v=7', 'app.js',
             'client.js', 'recovery.js', 'data.js', 'domain.js', 'ui.js', 'stats.js', 'vendor/supabase.js',
             'manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'icons/512.png')
    expected = {urljoin(BASE_URL, file) for file in files}
    assert set(urls) == expected, f"Diferencia de recursos públicos: {set(urls) ^ expected}"
    manifest = page.request.get(urljoin(BASE_URL, 'manifest.webmanifest')).json()
    for entry in manifest['icons']:
        icon = page.request.get(urljoin(BASE_URL, entry['src'])).body()
        assert icon[:8] == b'\x89PNG\r\n\x1a\n'
        assert int.from_bytes(icon[16:20], 'big') == int(entry['sizes'].split('x')[0])
    context.set_offline(True)
    page.reload()
    expect(page.locator('#enter')).to_be_enabled()
    expect(page.locator('#app')).to_be_hidden()
    browser.close()
    print('OK · Recursos estáticos disponibles sin conexión, agenda privada oculta')
