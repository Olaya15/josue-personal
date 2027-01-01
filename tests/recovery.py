"""Comprueba la recuperación con el SDK real y HTTP simulado, sin enviar correos."""

from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

from browser import BASE_URL, EMAIL, Backend, fits


class RecoveryBackend(Backend):
    def __init__(self):
        super().__init__()
        self.requests = []
        self.updates = 0
        self.agenda = False
        self.failure = None

    def handle(self, route):
        request = route.request
        url = urlsplit(request.url)
        if not (url.hostname or "").endswith(".supabase.co") or request.method == "OPTIONS":
            return super().handle(route)
        if url.path.startswith("/rest/"):
            self.agenda = True
            return route.abort()
        headers = {"access-control-allow-origin": request.headers["origin"]}
        if url.path == "/auth/v1/signup" and request.method == "POST":
            assert request.post_data_json["email"] == EMAIL
            assert parse_qs(url.query)["redirect_to"] == [BASE_URL]
            self.requests.append("signup")
            if self.failure:
                code, status = self.failure
                return route.fulfill(headers=headers, status=status, json={"error_code": code})
            return route.fulfill(headers=headers, json=self.user)
        if url.path == "/auth/v1/recover" and request.method == "POST":
            self.requests.append((request.post_data_json["email"], parse_qs(url.query).get("redirect_to")))
            if self.failure:
                code, status = self.failure
                return route.fulfill(headers=headers, status=status, json={"error_code": code})
            return route.fulfill(headers=headers, json={})
        if url.path == "/auth/v1/user" and request.method == "PUT":
            assert request.headers["authorization"] == "Bearer " + self.session["access_token"]
            assert request.post_data_json.get("password")
            self.updates += 1
            if self.failure:
                code, status = self.failure
                return route.fulfill(headers=headers, status=status, json={"error_code": code})
            return route.fulfill(headers=headers, json=self.user)
        return super().handle(route)

    def link(self):
        keys = ("access_token", "refresh_token", "expires_in", "token_type")
        return BASE_URL + "#" + urlencode({key: self.session[key] for key in keys} | {"type": "recovery"})


def private(page, backend):
    expect(page.locator("#app")).to_be_hidden()
    assert not page.evaluate("window.agendaVisible"), "Se mostró la agenda durante la recuperación"
    assert not backend.agenda, "Se consultaron datos privados durante la recuperación"
    assert not backend.blocked, "Se intentó contactar con otro servicio"
    assert page.evaluate("""() => [localStorage, sessionStorage].every(store =>
        !Object.keys(store).some(key => key === 'josue-recovery' || key.includes('-auth-token') ||
            store[key].includes('"access_token"') || store[key].includes('"refresh_token"')))""")


def exercise(browser, width):
    context = browser.new_context(viewport={"width": width, "height": 800}, service_workers="block")
    backend = RecoveryBackend()
    context.route("**/*", backend.handle)
    # Detecta incluso si se muestra la agenda momentáneamente entre dos comprobaciones.
    context.add_init_script("""
        window.agendaVisible = false;
        new MutationObserver(changes => {
          for (const change of changes) {
            if (change.target.id === 'app' && (!change.target.hidden || change.oldValue === null)) {
              window.agendaVisible = true;
            }
          }
        }).observe(document, {subtree:true, attributes:true, attributeFilter:['hidden'], attributeOldValue:true});
    """)
    page = context.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(error.name))
    page.goto(BASE_URL + "?origen=prueba")
    expect(page.locator("#enter")).to_be_enabled()
    page.locator("#forgotPassword").click()
    expect(page.locator("#recoveryForm")).to_be_visible()
    expect(page.locator("#loginForm")).to_be_hidden()
    email = page.locator("#recoveryEmail")
    email.fill("sin-arroba")
    page.locator("#sendRecovery").click()
    assert not email.evaluate("input => input.validity.valid")
    assert not backend.requests
    email.fill(EMAIL)
    page.locator("#sendRecovery").click()
    status = page.locator("#recoveryStatus")
    expect(status).to_be_visible()
    expect(status).to_contain_text("Si el correo")
    confirmation = status.inner_text()
    assert EMAIL not in status.inner_text()
    assert backend.requests == [(EMAIL, [BASE_URL])]
    fits(page)
    page.locator("#backToLogin").click()
    expect(page.locator("#loginForm")).to_be_visible()
    private(page, backend)

    # El mensaje no debe revelar si existe una cuenta. Ante un 429 bloquea reenvíos.
    for failure in [("user_not_found", 400), ("over_request_rate_limit", 429)]:
        backend.failure = failure
        page.reload()
        page.locator("#forgotPassword").click()
        email.fill("desconocido@example.invalid")
        page.locator("#sendRecovery").click()
        if failure[1] == 429:
            expect(page.locator("#recoveryError")).to_contain_text("Espera")
            expect(status).to_be_empty()
        else:
            expect(status).to_have_text(confirmation)
        expect(page.locator("#sendRecovery")).to_be_disabled()
        private(page, backend)
    backend.failure = None

    # Un enlace de correo se abre en un documento nuevo.
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(error.name))
    page.goto(backend.link())
    expect(page.locator("#resetForm")).to_be_visible()
    expect(page.locator("#loginForm")).to_be_hidden()
    assert not urlsplit(page.url).fragment
    private(page, backend)
    new = page.locator("#newPassword")
    confirm = page.locator("#confirmPassword")
    save = page.locator("#savePassword")
    new.fill(uuid4().hex[:6])
    confirm.fill(new.input_value())
    save.click()
    assert not new.evaluate("input => input.validity.valid")
    assert backend.updates == 0
    new.fill(uuid4().hex + "Az1!")
    confirm.fill(uuid4().hex + "Az1!")
    save.click()
    expect(page.locator("#resetError")).to_be_visible()
    expect(page.locator("#resetError")).to_contain_text("no coinciden")
    assert backend.updates == 0
    fits(page)
    backend.failure = ("weak_password", 422)
    confirm.fill(new.input_value())
    save.click()
    expect(page.locator("#resetError")).to_contain_text("segura")
    expect(save).to_be_enabled()
    assert backend.updates == 1
    private(page, backend)
    backend.failure = None
    new.fill(uuid4().hex + "Bz2!")
    confirm.fill(new.input_value())
    save.click()
    expect(page.locator("#loginForm")).to_be_visible()
    expect(page.locator("#resetForm")).to_be_hidden()
    expect(page.locator("#loginStatus")).to_contain_text("actualizada")
    assert backend.updates == 2
    assert not new.input_value() and not confirm.input_value()
    private(page, backend)
    page.reload()
    expect(page.locator("#enter")).to_be_enabled()
    private(page, backend)

    for link in ("#error_code=otp_expired&error=access_denied",
                 "#access_token=invalido&refresh_token=invalido&expires_in=3600&token_type=bearer&type=recovery"):
        page.goto(BASE_URL + "?prueba=1" + link)
        expect(page.locator("#recoveryForm")).to_be_visible()
        expect(page.locator("#recoveryError")).to_be_visible()
        expect(page.locator("#recoveryError")).not_to_be_empty()
        expect(page.locator("#resetForm")).to_be_hidden()
        assert not urlsplit(page.url).fragment
        private(page, backend)

    page.goto(backend.link().replace("#", "?prueba=cancelar#"))
    expect(page.locator("#resetForm")).to_be_visible()
    new.fill(uuid4().hex)
    page.locator("#cancelReset").click()
    expect(page.locator("#enter")).to_be_enabled()
    assert not new.input_value()
    assert backend.updates == 2
    private(page, backend)
    page.click("#createAccount")
    fits(page)
    page.fill("#signupEmail", EMAIL)
    password = uuid4().hex
    page.fill("#signupPassword", password)
    page.fill("#signupConfirm", uuid4().hex)
    page.click("#signupSubmit")
    expect(page.locator("#signupError")).to_contain_text("coinciden")
    assert "signup" not in backend.requests
    page.fill("#signupConfirm", password)
    backend.failure = ("signup_disabled", 422)
    page.click("#signupSubmit")
    expect(page.locator("#signupError")).to_contain_text("desactivado")
    backend.failure = None
    page.click("#signupSubmit")
    expect(page.locator("#loginStatus")).to_contain_text("confirmación")
    expect(page.locator("#signupPassword")).to_have_value("")
    private(page,backend)
    page.goto(backend.link().replace("#", "?registro=1#").replace("type=recovery", "type=signup"))
    expect(page.locator("#loginStatus")).to_contain_text("Correo confirmado")
    assert not urlsplit(page.url).fragment
    private(page,backend)
    page.goto(backend.link().replace("#", "?alta=1#").replace("type=recovery", "type=invite"))
    expect(page.locator("#resetForm")).to_contain_text("Activa tu cuenta")
    private(page,backend)
    assert not errors, errors
    context.close()
    print(f"OK · {width}px · registro, confirmación, invitación, recuperación y sesión aislada")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path="/usr/bin/chromium")
        for width in (320, 1280):
            exercise(chromium, width)
        chromium.close()
