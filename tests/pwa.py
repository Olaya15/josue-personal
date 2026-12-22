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
    page.wait_for_function("navigator.serviceWorker.getRegistration().then(r => !!r?.active)", timeout=15000)
    urls = page.evaluate("""async () => {
        const cache = await caches.open((await caches.keys())[0])
        return (await cache.keys()).map(request => request.url)
    }""")
    files = ('', 'index.html', 'style.css', 'stats.css', 'horizon.svg', 'mark.svg', 'app.js',
             'client.js', 'data.js', 'domain.js', 'ui.js', 'stats.js', 'vendor/supabase.js',
             'manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'icons/512.png')
    assert set(urls) == {urljoin(BASE_URL, file) for file in files}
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
