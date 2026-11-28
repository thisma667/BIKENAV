import os
# Parcours du projet (Aix, Londres) livrés avec l'appli : présence, chiffres Komoot, envoi avec carte fournie
import subprocess, time, sys, json
from playwright.sync_api import sync_playwright
DONNEES = os.environ.get('BIKENAV_DONNEES', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees'))   # réponses Overpass simulées, GPX d'essai
www, out = sys.argv[1], sys.argv[2]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8780', '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
ok = ko = 0
def chk(c, m):
    global ok, ko
    print(('OK    ' if c else 'ÉCHEC ') + m, flush=True); ok += bool(c); ko += (not c)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        err = []
        for (w, h, nom) in ((390, 844, 'p'), (844, 390, 'l')):
            c = b.new_context(bypass_csp=True, viewport={'width': w, 'height': h}, device_scale_factor=2)
            ov = {'n': 0}
            c.route('**/api/interpreter', lambda r: (ov.__setitem__('n', ov['n'] + 1), r.abort()))
            pg = c.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
            pg.goto('http://127.0.0.1:8780/index.html?demo')
            pg.click('.onglets [data-aller="v-parcours"]')
            pg.wait_for_function("document.getElementById('l-mes').innerText.includes('Londres')", timeout=30000); pg.wait_for_timeout(6000)
            t = pg.inner_text('#l-mes')
            if nom == 'p':
                chk('Valenciennes à Aix-la-Chapelle' in t and ('Komoot · 247 km · 1' in t and '550 m D+' in t), 'Aix : présent, chiffres Komoot (247 km, 1 550 m)')
                chk('Valenciennes à Londres' in t and 'Komoot · 337 km · D+ à relever' in t, 'Londres : présent, 337 km, D+ à relever')
            pg.screenshot(path=f'{out}/{nom}01_mes_parcours.png', full_page=True)
            if nom == 'p':
                pg.locator('.lien-parcours', has_text='Londres').click(); pg.wait_for_timeout(5000)
                chk(pg.inner_text('#t-dist') == '337 km' and pg.inner_text('#t-dplus') == '—' and 'Komoot' in pg.inner_text('#t-aide'), f"Tracer : Londres affiché avec les chiffres Komoot, sans recalcul ({pg.inner_text('#t-dist')!r}, {pg.inner_text('#t-dplus')!r}, {pg.inner_text('#t-aide')[:80]!r})")
                pg.screenshot(path=f'{out}/p02_londres.png', animations='disabled'); pg.click('#t-retour'); pg.wait_for_timeout(500)
                # GPX importé : distance du GPX, D+ Komoot saisi, revêtements par BRouter en suivant le tracé
                pg.set_input_files('#f-parcours', [os.path.join(DONNEES, 'extrait.gpx')]); pg.wait_for_timeout(1200)
                li = pg.locator('#l-mes li', has_text='Saint-Ghislain')
                chk('GPX · ' in li.inner_text() and 'D+ à saisir' in li.inner_text(), 'GPX importé : « ' + li.locator('small').inner_text() + ' »')
                li.locator('.lien-parcours').click(); pg.wait_for_timeout(1500); pg.click('#t-poignee')
                try:
                    pg.wait_for_function("document.querySelectorAll('#t-surf-l li i').length >= 2", timeout=60000)
                    chk(True, 'revêtements du GPX calculés par BRouter en suivant le tracé : ' + pg.inner_text('#t-surf-l').replace(chr(10), ' | ')[:120])
                except Exception:
                    chk(False, 'revêtements du GPX (BRouter injoignable ?)')
                pg.fill('#t-dplus-saisi', '612'); pg.press('#t-dplus-saisi', 'Tab'); pg.wait_for_timeout(500)
                chk(pg.inner_text('#t-dplus') == '612 m', 'D+ Komoot saisi : affiché 612 m')
                pg.screenshot(path=f'{out}/p04_gpx_detail.png', animations='disabled')
                pg.click('#t-retour'); pg.wait_for_timeout(500)
                chk('612 m D+' in pg.locator('#l-mes li', has_text='Saint-Ghislain').inner_text(), 'liste : D+ saisi repris')
                pg.click('.onglets [data-aller="v-compteur"]'); pg.click('#b-cnx'); pg.wait_for_selector('body[data-etat="connecte"]', timeout=20000)
                pg.click('.onglets [data-aller="v-parcours"]'); pg.wait_for_timeout(800)
                pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
                pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=240000)
                chk('Fournie avec le parcours' in pg.inner_text('[data-e=carte] small') and ov['n'] == 0, 'envoi d\'Aix : carte fournie avec le parcours (aucune requête Overpass)')
                chk('774 Ko' in pg.inner_text('[data-e=bncarte] small') or 'Ko' in pg.inner_text('[data-e=bncarte] small'), 'carte d\'Aix envoyée au compteur (démo) : ' + pg.inner_text('[data-e=bncarte] small'))
                pg.screenshot(path=f'{out}/p03_envoi_aix.png', animations='disabled'); pg.click('#envoi-sans')
            c.close()
        chk(not err, 'aucune erreur JavaScript' + (': ' + '; '.join(err[:3]) if err else ''))
        b.close()
finally:
    srv.terminate()
print(f'{ok} OK, {ko} échec(s)')
