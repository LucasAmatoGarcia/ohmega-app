"""Teste de ponta a ponta da interface em modo demonstração (Chrome real, tela de celular).

Uso: python3 tests/ui_test.py   (sobe um servidor local na porta 8765)
"""
import http.server
import re
import os
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

RAIZ = Path(__file__).resolve().parents[1]
PORTA = 8765
SHOTS = Path(os.environ.get("SHOTS", "/tmp"))


def servidor():
    os.chdir(RAIZ)
    handler = http.server.SimpleHTTPRequestHandler
    handler.log_message = lambda *a: None
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.TCPServer(("127.0.0.1", PORTA), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    srv = servidor()
    erros = []
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = nav.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True,
                              has_touch=True, accept_downloads=True, locale="pt-BR", timezone_id="America/Cuiaba")
        pg = ctx.new_page()
        # o teste roda sempre em modo demonstração, mesmo com o config.js apontando para o Supabase de verdade
        cfg = (RAIZ / "config.js").read_text(encoding="utf-8")
        cfg = re.sub(r"SUPABASE_URL: '[^']*'", "SUPABASE_URL: ''", cfg)
        cfg = re.sub(r"SUPABASE_KEY: '[^']*'", "SUPABASE_KEY: ''", cfg)
        pg.route("**/config.js", lambda r: r.fulfill(body=cfg, content_type="application/javascript"))
        pg.on("console", lambda m: m.type == "error" and erros.append(f"console: {m.text}"))
        pg.on("pageerror", lambda e: erros.append(f"pageerror: {e}"))

        pg.goto(f"http://localhost:{PORTA}/")
        expect(pg.locator(".ohm-entrada h1")).to_have_text("OHMEGA UFMT")
        pg.screenshot(path=str(SHOTS / "ui-1-login.png"))

        # validação do cadastro
        pg.click("text=Criar conta")
        pg.fill("input[name=nome]", "Teste")
        pg.fill("input[name=email]", "x@y.com")
        pg.fill("input[name=senha]", "12345678")
        pg.fill("input[name=senha2]", "87654321")
        pg.click("button[type=submit]")
        expect(pg.locator("#toast")).to_contain_text("não conferem")
        pg.click("text=Entrar >> nth=0")

        pg.fill("input[name=email]", "lucas@exemplo.com")
        pg.fill("input[name=senha]", "qualquer")
        pg.click("button[type=submit]")
        expect(pg.locator("#titulo")).to_have_text("Chat")
        expect(pg.locator("#b-chat")).to_have_text("5")
        # menção a você ainda não lida: "@" no canal
        expect(pg.locator(".canal:has-text('eletrica') .contador.cita")).to_have_count(1)
        expect(pg.locator("#b-avisos")).to_have_text("1")
        expect(pg.locator("#b-equipe")).to_have_text("2")
        pg.screenshot(path=str(SHOTS / "ui-2-canais.png"))

        # histórico longo: o canal abre com as 200 últimas e carrega as anteriores sob demanda
        pg.evaluate("""() => {
          const t = Omega.db.t.mensagens; const base = Date.now() - 40 * 864e5;
          for (let i = 0; i < 230; i++) t.push({ id: 90000 + i, canal_id: 1, autor_id: 'u-ana', texto: 'antiga ' + i,
            criado_em: new Date(base + i * 60e3).toISOString() });
        }""")
        # chat: enviar e receber resposta simulada
        pg.click(".canal:has-text('geral')")
        expect(pg.locator("#mais-antigas")).to_be_visible()
        antes = pg.locator(".msg").count()
        pg.click("#mais-antigas")
        expect(pg.locator(".msg .txt:has-text('antiga 0')")).to_have_count(1)
        assert pg.locator(".msg").count() > antes
        expect(pg.locator("#mais-antigas")).to_have_count(0)
        expect(pg.locator(".canal-topo")).to_be_visible()
        pg.fill(".compor textarea", "Teste do app: tudo certo por aqui?")
        pg.click(".enviar")
        expect(pg.locator(".msg.minha .txt").last).to_have_text("Teste do app: tudo certo por aqui?")
        expect(pg.locator(".msg:not(.minha) .txt").last).to_have_text("Boa! Vejo isso hoje à noite e te falo.", timeout=6000)
        # mensagem de colega em outro canal (chega ~7 s após o login)
        expect(pg.locator("#b-chat")).to_have_text("6", timeout=9000)
        pg.screenshot(path=str(SHOTS / "ui-3-conversa.png"))
        # apagar a própria mensagem pelo diálogo do app
        pg.click(".msg.minha .txt >> text=Teste do app")
        expect(pg.locator(".dialogo")).to_contain_text("Apagar esta mensagem?")
        pg.click(".dialogo [data-r='1']")
        expect(pg.locator(".msg.minha .txt:has-text('Teste do app')")).to_have_count(0)
        # menção: "@an" sugere a Ana; Enter escolhe; a mensagem sai com a menção destacada e gravada
        ta = pg.locator(".compor textarea")
        ta.click()
        ta.press_sequentially("Valeu @an")
        expect(pg.locator("#sugestoes .sug")).to_have_count(1)
        expect(pg.locator("#sugestoes .sug.ativo")).to_contain_text("Ana Souza")
        pg.screenshot(path=str(SHOTS / "ui-3b-mencao.png"))
        ta.press("Enter")
        expect(pg.locator("#sugestoes")).to_be_hidden()
        assert ta.input_value() == "Valeu @Ana Souza ", ta.input_value()
        ta.press_sequentially("confere a solda?")
        pg.click(".enviar")
        expect(pg.locator(".msg.minha .mencao").last).to_have_text("@Ana Souza")
        ultima = pg.evaluate("() => Omega.db.t.mensagens.at(-1)")
        assert ultima["mencoes"] == ["u-ana"] and ultima["texto"] == "Valeu @Ana Souza confere a solda?", ultima
        # digitada à mão, só com o primeiro nome (único na equipe), também conta
        ta.fill("@bruno e @Gabriela Alves, amanhã 8h no lab")
        pg.click(".enviar")
        expect(pg.locator(".msg.minha .mencao")).to_have_count(3)
        assert sorted(pg.evaluate("() => Omega.db.t.mensagens.at(-1).mencoes")) == ["u-bruno", "u-gabi"]
        pg.click(".voltar")
        expect(pg.locator(".canal:has-text('eletrica') .contador:not(.cita)")).to_have_text("2")
        pg.click(".canal:has-text('eletrica')")
        expect(pg.locator(".msg.cita-eu .mencao")).to_have_text("@Você (demo)")
        pg.click(".voltar")
        expect(pg.locator(".canal:has-text('eletrica') .contador")).to_have_count(0)

        # canal novo (admin), com nome normalizado
        pg.click("#btn-topo")
        pg.fill("input[name=nome]", "Aerodinâmica Teste")
        pg.click(".folha button.primario")
        expect(pg.locator(".canal:has-text('aerodinamica-teste')")).to_be_visible()

        # tarefas
        pg.click(".abas button[data-aba=tarefas]")
        expect(pg.locator("#titulo")).to_have_text("Tarefas")
        expect(pg.locator(".tarefa")).to_have_count(1)  # "Minhas"
        pg.click(".filtros button[data-f=todas]")
        total = pg.locator(".tarefa").count()
        assert total >= 9, total
        pg.click("#btn-topo")
        pg.fill("input[name=titulo]", "Testar inversor na bancada")
        pg.select_option("select[name=meta_id]", label="Protótipo rodando no campus")
        pg.click(".folha button.primario")
        nova = pg.locator(".tarefa:has-text('Testar inversor na bancada')")
        expect(nova).to_have_count(1)
        nova.locator(".st-dot").click()
        expect(pg.locator(".tarefa.fazendo:has-text('Testar inversor na bancada')")).to_have_count(1)
        expect(pg.locator(".meta").first).to_contain_text("/6 tarefas")
        pg.screenshot(path=str(SHOTS / "ui-4-tarefas.png"), full_page=False)

        # reuniões: presença + calendário
        pg.click(".abas button[data-aba=reunioes]")
        pg.click(".reuniao >> nth=0")
        pg.click(".folha [data-resp=vou]")
        expect(pg.locator(".folha [data-resp=vou].ativo")).to_have_count(1)
        with pg.expect_download() as d:
            pg.click("#ics")
        ics = Path(d.value.path()).read_text(encoding="utf-8")
        assert ics.startswith("BEGIN:VCALENDAR") and "BEGIN:VALARM" in ics and "TRIGGER:-PT60M" in ics, ics[:200]
        pg.screenshot(path=str(SHOTS / "ui-5-reuniao.png"))
        expect(pg.locator("#bloco-chamada")).to_contain_text("abre 30 min antes")
        pg.click("#folha-fundo", position={"x": 20, "y": 20})
        expect(pg.locator(".reuniao >> nth=0")).to_contain_text("você: Vou")
        # chamada da reunião passada: 5 de 6; marcar o Diego e salvar
        pg.click(".reuniao[data-r='3']")
        expect(pg.locator("#bloco-chamada")).to_contain_text("5 presentes de 6")
        pg.click("#fazer-chamada")
        expect(pg.locator(".chamada-item")).to_have_count(6)
        expect(pg.locator("#ch-salvar")).to_have_text("Salvar chamada · 5 presentes")
        pg.locator(".chamada-item:has-text('Diego Rocha') input").check()
        expect(pg.locator("#ch-salvar")).to_have_text("Salvar chamada · 6 presentes")
        pg.wait_for_timeout(450)
        pg.screenshot(path=str(SHOTS / "ui-5b-chamada.png"))
        pg.click("#ch-salvar")
        expect(pg.locator("#bloco-chamada")).to_contain_text("6 presentes de 6")
        assert pg.evaluate("() => Omega.db.t.chamada.find((c) => c.membro_id === 'u-diego').presente") is True
        pg.click("#folha-fundo", position={"x": 20, "y": 20})
        pg.click("#btn-topo")
        pg.fill("input[name=titulo]", "Visita técnica")
        pg.fill("input[name=local]", "Laboratório")
        pg.evaluate("() => { const i = document.querySelector('input[name=link]'); i.type = 'text'; i.value = 'javascript:alert(1)'; }")
        pg.click(".folha button.primario")
        expect(pg.locator("#toast")).to_contain_text("https://")
        pg.fill("input[name=link]", "")
        pg.click(".folha button.primario")
        expect(pg.locator(".reuniao:has-text('Visita técnica')")).to_have_count(1)

        # avisos (aberto por rota, como faz o toque numa notificação)
        pg.evaluate("() => { location.hash = '#avisos'; }")
        expect(pg.locator("#titulo")).to_have_text("Avisos")
        assert pg.evaluate("() => location.hash") == "", "rota não foi limpa"
        pg.click(".aviso.novo")
        expect(pg.locator("#b-avisos")).to_be_hidden()
        pg.click("#btn-topo")
        pg.fill("input[name=titulo]", "Treino de segurança elétrica sábado")
        pg.check("input[name=urgente]")
        pg.click(".folha button.primario")
        expect(pg.locator(".aviso.urgente:has-text('Treino de segurança')")).to_have_count(1)
        pg.screenshot(path=str(SHOTS / "ui-6-avisos.png"))

        # equipe: aprovar cadastro
        pg.click(".abas button[data-aba=equipe]")
        expect(pg.locator(".pendente")).to_have_count(2)
        pg.click("[data-aprovar] >> nth=0")
        expect(pg.locator(".pendente")).to_have_count(1)
        expect(pg.locator("#b-equipe")).to_have_text("1")
        pg.screenshot(path=str(SHOTS / "ui-7-equipe.png"), full_page=True)

        # frequência: resumo do ano e relatório da equipe com planilha
        expect(pg.locator("#minha-freq")).to_contain_text("Este ano: 1 de 1 reuniões com chamada (100%) · 1h30")
        pg.click("#freq")
        expect(pg.locator(".tab-freq tbody tr")).to_have_count(7)
        expect(pg.locator(".tab-freq tr:has-text('Diego Rocha')")).to_contain_text("1/1")
        expect(pg.locator(".tab-freq tr:has-text('Eduarda Pires')")).to_contain_text("—")
        pg.wait_for_timeout(450)  # folha terminando de subir
        pg.locator("#folha").screenshot(path=str(SHOTS / "ui-7b-frequencia.png"))
        with pg.expect_download() as d:
            pg.click("#freq-csv")
        csv = Path(d.value.path()).read_bytes().decode("utf-8")
        assert csv.startswith("\ufeffNome;Área;Reuniões com chamada;Presenças;Faltas;Frequência (%);Horas\r\n"), csv[:120]
        assert "Diego Rocha;Marketing;1;1;0;100;1,5\r\n" in csv and "Eduarda Pires;Elétrica;0;0;0;;0,0\r\n" in csv, csv
        assert d.value.suggested_filename.startswith("frequencia-ohmega-"), d.value.suggested_filename
        pg.fill("input[name=de]", "2000-01-01")
        pg.fill("input[name=ate]", "2000-01-31")
        pg.click("#f-freq button")
        expect(pg.locator("#freq-tab")).to_contain_text("Nenhuma chamada no período")
        expect(pg.locator("#freq-csv")).to_be_disabled()
        pg.click("#folha-fundo", position={"x": 20, "y": 20})

        # notificações: na demonstração explica; preferência do chat salva no perfil
        expect(pg.locator(".nota:has-text('demonstração as notificações')")).to_have_count(1)
        pg.uncheck("#push-chat")
        expect(pg.locator("#toast")).to_contain_text("não vou avisar")
        assert pg.evaluate("() => Omega.estado.perfil.notif_chat") is False

        # admin gera senha provisória para um membro
        pg.click(".pessoa[data-p='u-bruno']")
        pg.click("#redef")
        pg.click(".dialogo [data-r='1']")
        expect(pg.locator("#senha-prov")).to_have_text(re.compile(r"^Ohm-[A-Z2-9]{4}-[A-Z2-9]{4}$"))
        pg.screenshot(path=str(SHOTS / "ui-8-senha.png"))
        pg.click(".folha [data-fechar]")

        # sair (com confirmação no diálogo do app)
        pg.click("#sair")
        pg.click(".dialogo [data-r='1']")
        expect(pg.locator(".ohm-entrada")).to_be_visible()
        # esqueci a senha: orienta a pedir ao admin (o e-mail grátis do Supabase não chega aos membros)
        pg.click("#esqueci")
        expect(pg.locator(".dialogo")).to_contain_text("admin")
        expect(pg.locator(".dialogo [data-r='0']")).to_have_count(0)
        pg.click(".dialogo [data-r='1']")
        expect(pg.locator(".dialogo")).to_have_count(0)
        nav.close()
    srv.shutdown()

    erros = [e for e in erros if "favicon" not in e]
    if erros:
        print("ERROS NO CONSOLE:\n  " + "\n  ".join(erros))
        return 1
    print("UI OK: login, chat (envio, resposta, menções, canal novo), tarefas, metas, reuniões (.ics, chamada), avisos, aprovação, frequência (CSV), sair")
    return 0


if __name__ == "__main__":
    sys.exit(main())
