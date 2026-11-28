# 0.7.0 : D+ de la source envoyé avec le GPX (extension bikenav:denivele_m), portrait et paysage
import subprocess, time, sys, json, os
from playwright.sync_api import sync_playwright
www, out = sys.argv[1], sys.argv[2]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8781', '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
ok = ko = 0
def chk(c, m):
    global ok, ko
    print(('OK    ' if c else 'ÉCHEC ') + m, flush=True); ok += bool(c); ko += (not c)
LIRE = """() => { const d = globalThis.__disqueDemo; const k = [...d.keys()].find(k => k.endsWith('.gpx'));
  return k ? [k, new TextDecoder().decode(d.get(k)).slice(0, 1200)] : null; }"""
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        err = []
        for (w, h, nom) in ((390, 844, 'p'), (844, 390, 'l')):
            c = b.new_context(bypass_csp=True, viewport={'width': w, 'height': h}, device_scale_factor=2)
            c.route('**/api/interpreter', lambda r: r.abort())
            pg = c.new_page(); pg.on('pageerror', lambda e: err.append(str(e)))
            pg.goto('http://127.0.0.1:8781/index.html?demo')
            V = json.load(open(os.path.join(www, '..', 'package.json')))['version']
            chk(V in pg.inner_text('.pied'), f'{nom} : version {V} affichée')
            pg.click('.onglets [data-aller="v-compteur"]'); pg.click('#b-cnx'); pg.wait_for_selector('body[data-etat="connecte"]', timeout=20000)
            pg.click('.onglets [data-aller="v-parcours"]')
            pg.wait_for_function("document.getElementById('l-mes').innerText.includes('Aix')", timeout=30000); pg.wait_for_timeout(1500)
            pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
            pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=240000)
            g = pg.inner_text('[data-e=gpx] small')
            chk('D+ 1' in g and '550 m transmis' in g, f'{nom} : étape GPX « {g} »')
            k, t = pg.evaluate(LIRE)
            chk('<bikenav:denivele_m xmlns:bikenav="https://thisma667.github.io/BIKENAV/gpx/1">1550</bikenav:denivele_m>' in t and t.index('denivele_m') < t.index('</metadata>'),
                f'{nom} : {k} reçu par le compteur fictif avec le D+ 1550 dans <metadata>')
            pg.screenshot(path=f'{out}/{nom}01_envoi_aix_dplus.png', animations='disabled'); pg.click('#envoi-sans')
            if nom == 'p':
                # parcours sans D+ connu (Londres) : GPX inchangé, pas de mention
                pg.evaluate("globalThis.__disqueDemo.forEach((v, k) => k.endsWith('.gpx') && globalThis.__disqueDemo.delete(k))")
                pg.wait_for_timeout(800); pg.evaluate("document.getElementById('envoi-msg').textContent = ''")
                pg.locator('#l-mes li', has_text='Londres').locator('button:has-text("Envoyer")').click()
                pg.wait_for_function("document.getElementById('envoi-msg').textContent.includes('sur le compteur')", timeout=240000)
                g = pg.inner_text('[data-e=gpx] small'); k, t = pg.evaluate(LIRE)
                chk('transmis' not in g and 'denivele_m' not in t, f'Londres (D+ à relever) : GPX sans extension, étape « {g} »')
                pg.click('#envoi-sans')
            c.close()
        chk(not err, 'aucune erreur JavaScript' + (': ' + '; '.join(err[:3]) if err else ''))
        b.close()
finally:
    srv.terminate()
print(f'{ok} OK, {ko} échec(s)')
