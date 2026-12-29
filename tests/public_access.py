"""Comprobación pública y de solo lectura del proyecto configurado. Sin credenciales privadas."""
import json
import re
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def check():
    source = (Path(__file__).resolve().parents[1] / "client.js").read_text()
    project = re.search(r"https://[a-z0-9]+\.supabase\.co", source).group()
    key = re.search(r"sb_publishable_[\w-]+", source).group()
    http = build_opener(NoRedirect)
    headers = {"apikey": key, "Prefer": "count=exact"}
    with http.open(Request(project + "/auth/v1/settings", headers=headers), timeout=15) as response:
        disabled = json.load(response).get("disable_signup") is True
    print("Registro público desactivado" if disabled else "Revisar el registro público en Authentication")
    safe = disabled
    for table in ("profiles", "schedule_templates", "activities", "activity_logs", "daily_logs"):
        path = f"/rest/v1/{table}?select=user_id&limit=1"
        # HEAD nunca devuelve registros, incluso si existen permisos incorrectos.
        req = Request(project + path, headers=headers, method="HEAD")
        try:
            with http.open(req, timeout=15) as response:
                ok = response.headers.get("Content-Range", "").endswith("/0")
        except HTTPError as error:
            ok = error.code in (401, 403)
        print(table, "sin filas visibles para anon" if ok else "revisar permisos, esquema o conectividad")
        safe = safe and ok
    return safe


if __name__ == "__main__":
    try:
        sys.exit(0 if check() else 1)
    except (URLError, TimeoutError) as error:
        sys.exit(f"No se pudo comprobar Supabase ({error}).")
