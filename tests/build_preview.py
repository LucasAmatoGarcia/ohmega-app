"""Gera dist/preview.html: o app inteiro num arquivo só, em modo demonstração (para visualizar sem servidor)."""
import base64
import json
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
SAIDA = RAIZ / "dist" / "preview.html"


def b64(caminho: Path) -> str:
    return base64.b64encode(caminho.read_bytes()).decode("ascii")


def main():
    css = (RAIZ / "css" / "app.css").read_text(encoding="utf-8")
    css = re.sub(r'url\(\.\./fonts/([^)]+)\) format\("woff2"\)',
                 lambda m: f'url(data:font/woff2;base64,{b64(RAIZ / "fonts" / m.group(1))}) format("woff2")', css)
    png = lambda nome: "data:image/png;base64," + b64(RAIZ / "icons" / nome)
    logo, marca, fav = png("simbolo.png"), png("marca.png"), png("favicon-64.png")
    cfg = {"SUPABASE_URL": "", "SUPABASE_KEY": "", "NOME": "OHMEGA UFMT", "CURTO": "OHMEGA", "ACENTO": "#59BE48",
           "LOGO": logo, "MARCA": marca, "AREAS": ["Elétrica", "Mecânica", "Gestão", "Marketing", "Outra"], "SEM_SW": True, "PREVIEW": True}
    scripts = [f"window.OMEGA_CONFIG = {json.dumps(cfg, ensure_ascii=False)};"]
    for nome in ["util.js", "db.js", "demo.js", "ics.js", "app.js"]:
        js = (RAIZ / "js" / nome).read_text(encoding="utf-8")
        assert "</script" not in js.lower(), nome
        scripts.append(js)
    html = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<title>OHMEGA UFMT — app (demonstração)</title>
<link rel="icon" href="{fav}">
<style>
{css}
</style>
</head>
<body>
<div id="app"><div class="carregando">Carregando…</div></div>
<script>
{chr(10).join(scripts)}
</script>
</body>
</html>
"""
    SAIDA.parent.mkdir(exist_ok=True)
    SAIDA.write_text(html, encoding="utf-8")
    print(SAIDA, f"{len(html) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
