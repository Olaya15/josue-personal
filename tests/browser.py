"""Pruebas de la interfaz con el cliente real y un Supabase simulado en memoria.

Ejecutar con python3 tests/browser.py y un servidor local en el puerto 3000.
No se contacta con Supabase ni se comprueban las políticas RLS del proyecto.
"""

import base64
import calendar
import json
import os
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

BASE_URL = os.getenv("BASE_URL", "http://127.0.0.1:3000/").rstrip("/") + "/"
ORIGIN = urlsplit(BASE_URL)
if ORIGIN.hostname not in ("localhost", "127.0.0.1", "::1"):
    raise ValueError("BASE_URL debe apuntar al servidor de pruebas local")

EMAIL = "prueba@example.invalid"
TABLES = ("activities", "activity_logs", "daily_logs", "profiles", "schedule_templates")


def encode(data):
    return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")


class Backend:
    """Emula solo el contrato HTTP que utiliza esta interfaz."""

    def __init__(self):
        self.tables = {name: [] for name in TABLES}
        self.extended = False
        self.goals_enabled = False
        self.blocked = []
        self.fail_next = None
        self.expired = False
        self.user_id = str(uuid4())
        self.user = {
            "id": self.user_id,
            "email": EMAIL,
            "role": "authenticated",
            "user_metadata": {"name": "Demo", "full_name": "Demo"},
        }
        payload = {"sub": self.user_id, "exp": int(time.time()) + 3600, "role": "authenticated"}
        self.session = {
            "user": self.user,
            "token_type": "bearer",
            "expires_in": 3600,
            "access_token": ".".join([encode({"alg": "HS256"}), encode(payload), encode("simulado")]),
            "refresh_token": str(uuid4()),
        }

    def handle(self, route):
        request = route.request
        url = urlsplit(request.url)
        if (url.scheme, url.netloc) == (ORIGIN.scheme, ORIGIN.netloc):
            return route.continue_()
        if url.scheme != "https" or not (url.hostname or "").endswith(".supabase.co"):
            self.blocked.append(url.hostname)
            return route.abort()

        headers = {
            "access-control-allow-origin": request.headers.get("origin", "*"),
            "access-control-allow-headers": request.headers.get("access-control-request-headers", "*"),
            "access-control-allow-methods": "GET,POST,PATCH,PUT,OPTIONS",
            "access-control-expose-headers": "Content-Range",
        }

        def reply(data=None, status=200):
            if data is None:
                return route.fulfill(status=status, headers=headers, body="")
            return route.fulfill(status=status, headers=headers, json=data)

        method = request.method
        if method == "OPTIONS":
            return reply(status=204)
        if self.fail_next == (method, url.path.split("/")[-1]):
            self.fail_next = None
            return route.abort("connectionfailed")

        if url.path == "/auth/v1/token" and method == "POST":
            if request.post_data_json.get("email") == "desconocido@example.invalid":
                return reply({"error_code": "invalid_credentials", "message": "Invalid login credentials"}, 400)
            return reply(self.session)
        if url.path == "/auth/v1/settings":
            return reply({"disable_signup": True})
        if (self.expired and url.path.startswith("/rest/")) or (
            request.headers.get("authorization") != "Bearer " + self.session["access_token"]
        ):
            return reply({"message": "Sesión caducada", "code": "PGRST301"}, 401)
        if url.path == "/auth/v1/logout":
            return reply(status=204)
        if url.path == "/auth/v1/user":
            if method == "PUT":
                self.user["user_metadata"].update(request.post_data_json["data"])
            return reply(self.user)

        table = url.path.removeprefix("/rest/v1/")
        if table.startswith('ascenso_') and (not self.goals_enabled or table not in self.tables):
            return reply({"code": "PGRST205"}, 404)
        if table not in self.tables or method not in ("GET", "POST", "PATCH"):
            self.blocked.append((method, url.path))
            return reply({"message": "Ruta inesperada"}, 404)
        query = parse_qs(url.query)
        columns = query.get("select", ["*"])[0].split(",")
        if table == "activities" and not self.extended and "pillars" in columns:
            return reply({"code": "42703", "message": "column activities.pillars does not exist"}, 400)
        rows = self.tables[table]
        result = [row for row in rows if row["user_id"] == self.user_id]
        for key, filters in query.items():
            if key in {"select", "limit", "offset", "order", "on_conflict", "columns"}:
                continue
            for condition in filters:
                op, val = condition.split(".", 1)
                if op == "eq":
                    result = [row for row in result if str(row[key]) == val]
                elif op == 'not' and val == 'is.null':
                    result = [row for row in result if row.get(key) is not None]
                elif op == "gte":
                    result = [row for row in result if row[key] >= val]
                elif op == "lte":
                    result = [row for row in result if row[key] <= val]
                else:
                    raise AssertionError(f"Filtro sin simular: {op}")

        prefer = request.headers.get("prefer", "")
        if method == "GET":
            for sort in reversed(query.get("order", [""])[0].split(",")):
                if sort:
                    key = sort.split(".")[0]
                    result.sort(key=lambda r: r[key], reverse=".desc" in sort)
            total = len(result)
            start = int(query.get("offset", [0])[0])
            result = result[start:start + int(query.get("limit", [total])[0])]
            span = f"{start}-{start + len(result) - 1}" if result else "*"
            headers["content-range"] = f"{span}/{total}"
        elif method == "POST":
            data = request.post_data_json
            conflict = query.get("on_conflict", [""])[0].split(",")
            result = []
            for row in data if isinstance(data, list) else [data]:
                assert row["user_id"] == self.user_id
                old = next((r for r in rows if all(k in r and r[k] == row[k] for k in conflict)), None)
                if old:
                    if "ignore-duplicates" in prefer:
                        continue
                    old.update(row)
                    result.append(old)
                else:
                    if table == "ascenso_goals":
                        row.setdefault("id", str(uuid4()))
                    if table == "activities":
                        row.setdefault("id", str(uuid4()))
                        row.setdefault("active", True)
                    rows.append(row)
                    result.append(row)
        else:
            for row in result:
                row.update(request.post_data_json)
        if method != "GET" and "return=representation" not in prefer:
            return reply(status=201 if method == "POST" else 204)
        if columns != ["*"]:
            result = [{k: row.get(k) for k in columns} for row in result]
        if "vnd.pgrst.object" in request.headers.get("accept", ""):
            if len(result) != 1:
                return reply({"code": "PGRST116", "message": "Se esperaba una fila"}, 406)
            return reply(result[0])
        return reply(result)


def mock_backend(context):
    state = Backend()
    context.route("**/*", state.handle)
    return state


def login(page):
    page.goto(BASE_URL)
    expect(page.locator("#app")).to_be_hidden()
    page.locator("#email").fill(EMAIL)
    page.locator("#password").fill(str(uuid4()))
    page.locator("#enter").click()
    expect(page.locator("#app")).to_be_visible()


def fits(page):
    width, viewport = page.evaluate("() => [document.documentElement.scrollWidth, innerWidth]")
    assert width <= viewport, f"Desbordamiento horizontal: {width} > {viewport}"


def navigate(page, section):
    page.locator(f'[data-page="{section}"]').click()
    expect(page.locator(f"#{section}Page")).to_be_visible()
    fits(page)


def exercise(browser, width, extended):
    context = browser.new_context(
        viewport={"width": width, "height": 820},
        has_touch=width < 600,
        service_workers="block",
        timezone_id="Asia/Tokyo",  # la fecha de la agenda debe seguir en México
    )
    state = mock_backend(context)
    state.extended = extended
    errors = []
    page = context.new_page()
    page.set_default_timeout(5000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(BASE_URL)
    page.locator("#email").fill("desconocido@example.invalid")
    page.locator("#password").fill(str(uuid4()))
    page.locator("#enter").click()
    expect(page.locator("#loginError")).to_contain_text("contraseña")
    expect(page.locator("#password")).to_have_value("")
    expect(page.locator("#app")).to_be_hidden()
    fits(page)
    login(page)
    fits(page)
    tasks = page.locator("#tasks")
    check = tasks.locator(".check")
    expect(tasks).to_be_visible()
    expect(check).to_have_count(0)
    expect(page.locator("#percent")).to_have_text("—")
    page.locator("#profile").click()
    page.locator("#displayName").fill("Ejemplo")
    page.locator("#nameForm .primary").click()
    expect(page.locator("#greeting")).to_contain_text("Ejemplo")

    # El nombre intencionadamente contiene texto que parece HTML.
    title = "Ensayo <em>de prueba</em>"
    expect(page.locator('#dailyMessage')).to_be_visible()
    expect(page.locator('#addActivity')).to_be_hidden()
    navigate(page,'routine')
    page.locator("#addActivity").click()
    page.locator("#title").fill(title)
    page.locator("#start").fill("00:50")
    page.locator("#end").fill("00:25")
    page.locator("#saveActivity").click()
    expect(page.locator("#editError")).to_contain_text("posterior")
    assert not state.tables["activities"]
    page.locator("#start").fill("00:00")
    expect(page.locator("#extra")).to_be_visible(visible=extended)
    if extended:
        page.locator("#tags label").first.click()
    fits(page)
    page.locator("#saveActivity").click()
    expect(page.locator("#activityForm")).to_be_hidden()
    navigate(page, "today")
    expect(tasks).to_contain_text(title)
    expect(tasks.locator("em")).to_have_count(0)
    expect(check).to_have_attribute("aria-pressed", "false")
    assert len(state.tables["activities"]) == len(state.tables["activity_logs"]) == 1
    instance = state.tables["activity_logs"][0]
    assert instance["day"] == page.evaluate(
        "() => new Date().toLocaleDateString('sv-SE', {timeZone:'America/Mexico_City'})"
    )
    if extended:
        assert len(json.loads(instance["notes"])["pillars"]) == 1

    def change(button, status):
        with page.expect_response(lambda response: response.request.method == "PATCH"
                                  and "/activity_logs" in response.url):
            button.click()
        assert instance["status"] == status
        expect(check).to_be_enabled()
        expect(check).to_have_attribute("aria-pressed", str(status == "completed").lower())
        expect(tasks.locator(".skip")).to_have_attribute("aria-pressed", str(status == "skipped").lower())
        expect(page.locator("#percent")).to_have_text(
            {"completed": "100%", "pending": "0%", "skipped": "—"}[status]
        )

    state.fail_next = ("PATCH", "activity_logs")
    check.click()
    expect(page.locator("#error")).to_be_visible()
    expect(check).to_have_attribute("aria-pressed", "false")
    assert instance["status"] == "pending"
    change(check, "completed")
    page.reload()
    expect(check).to_have_attribute("aria-pressed", "true")
    # Segundo dispositivo con almacenamiento local independiente.
    peer = browser.new_context(service_workers="block")
    peer.route("**/*", state.handle)
    other = peer.new_page()
    login(other)
    expect(other.locator("#tasks .check")).to_have_attribute("aria-pressed", "true")
    change(check, "pending")
    other.locator("#refresh").click()
    expect(other.locator("#tasks .check")).to_have_attribute("aria-pressed", "false")
    peer.close()
    change(tasks.locator(".skip"), "skipped")
    change(tasks.locator(".skip"), "pending")
    assert len(state.tables["activity_logs"]) == 1

    # Un cambio de estado no debe borrar un borrador del diario.
    navigate(page, "journal")
    notes = page.locator("#notes")
    draft = "Borrador de prueba\nSegunda línea."
    notes.fill(draft)
    navigate(page, "today")
    change(check, "completed")
    navigate(page, "journal")
    expect(notes).to_have_value(draft)
    with page.expect_response(lambda response: response.request.method == "POST"
                              and "/daily_logs" in response.url):
        page.locator("#saveNotes").click()
    expect(page.locator("#noteStatus")).to_have_text("Guardada")
    page.reload()
    navigate(page, "journal")
    expect(notes).to_have_value(draft)

    # Contrastar los datos descargados con las operaciones anteriores.
    with page.expect_download() as info:
        page.locator("#export").click()
    backup = json.loads(Path(info.value.path()).read_text(encoding="utf-8"))
    for table in TABLES:
        assert backup[table] == state.tables[table], f"Respaldo distinto: {table}"
    assert backup["daily_logs"][0]["notes"] == draft
    assert backup["activity_logs"][0]["status"] == "completed"

    navigate(page, "week")
    expect(page.locator("#week .weekDay")).to_have_count(7)
    expect(page.locator("#weekSummary")).to_contain_text("100%")
    navigate(page, "stats")
    year, month, _ = map(int, instance["day"].split("-"))
    for period, count in (("7", 7), ("30", 30), ("month", calendar.monthrange(year, month)[1])):
        page.locator(f'[data-days="{period}"]').click()
        expect(page.locator("#metrics")).to_contain_text("100%")
        expect(page.locator("#chart .statBar")).to_have_count(count)
        expect(page.locator("#chart .statBar.full")).to_have_count(1)
        expect(page.locator("#pillars")).to_be_visible(visible=extended)
        fits(page)
    page.click("#openYear")
    expect(page.locator(".annualCard .areaPercent")).to_have_text("100%")
    expect(page.locator(".annualCard h3")).to_have_text(title)
    fits(page)
    page.click(".yearChoice button")
    expect(tasks).to_contain_text(title)
    navigate(page, "routine")
    page.locator("#routine .edit").click()
    page.locator("#title").fill("Título nuevo")
    page.locator("#saveActivity").click()
    expect(page.locator("#routine")).to_contain_text("Título nuevo")
    navigate(page, "today")
    expect(tasks).to_contain_text(title)
    page.locator("#prev").click()
    expect(check).to_have_count(0)
    page.locator("#today").click()
    expect(check).to_have_count(1)
    page.locator("#next").click()
    expect(tasks).to_contain_text("Título nuevo")
    assert len(state.tables["activity_logs"]) == 1
    page.locator("#today").click()
    expect(tasks).to_contain_text(title)
    navigate(page, "routine")
    with page.expect_response(lambda response: response.request.method == "PATCH"
                              and "/activities" in response.url):
        page.locator("#routine .archive").click()
    assert state.tables["activities"][0]["active"] is False
    navigate(page, "today")
    expect(check).to_have_attribute("aria-pressed", "true")
    state.expired = True
    page.locator("#refresh").click()
    expect(page.locator("#error")).to_contain_text("sesión")
    page.locator("#logout").click()
    expect(page.locator("#app")).to_be_hidden()
    expect(page.locator("#email")).to_be_visible()
    expect(notes).to_have_value("")
    expect(tasks).to_be_empty()
    page.reload()
    expect(page.locator("#email")).to_be_visible()
    expect(page.locator("#app")).to_be_hidden()
    assert not errors, errors
    assert not state.blocked, state.blocked
    context.close()
    print(f"OK · {width}px · esquema {'ampliado' if extended else 'base'}")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium")
        exercise(browser, 360, False)
        exercise(browser, 1280, True)
        browser.close()
