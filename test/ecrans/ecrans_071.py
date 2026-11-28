# Compagnon 0.7.1 : corrections de l'audit du 27/11, SANS contourner la politique de sécurité (CSP)
# de la page : la carte héros, le Tracer (MapLibre, deux fonds), la carte fabriquée dans le Worker,
# la confirmation de mise à jour, l'annulation, la sortie en cours. Portrait et paysage.
# Usage : python3 ecrans_071.py <www> <sortie>
import subprocess, time, sys, json, os
from playwright.sync_api import sync_playwright
DONNEES = os.environ.get('BIKENAV_DONNEES', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'donnees'))   # réponses Overpass simulées, GPX d'essai
www, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8792', '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = 'http://127.0.0.1:8792/index.html'
ok = ko = 0
def chk(c, m):
    global ok, ko
    print(('OK    ' if c else 'ÉCHEC ') + m, flush=True); ok += bool(c); ko += (not c)
# la CSP interdit l'évaluation de texte : on attend en interrogeant la page depuis Python
def attendre(pg, js, t=60):
    t0 = time.time()
    while time.time() - t0 < t:
        if pg.evaluate(js): return True
        time.sleep(.25)
    return False
VIOL = "document.addEventListener('securitypolicyviolation', e => (window.__csp ||= []).push(e.violatedDirective + ' ' + e.blockedURI));"
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        def ctx(w, h):
            c = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2)
            c.route('**/api/interpreter', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'elements': json.load(open(os.path.join(DONNEES, 'o001.json')))})))
            c.add_init_script(VIOL)
            return c
        def page(c, q='?demo'):
            pg = c.new_page(); pg.err = []
            pg.on('pageerror', lambda e: pg.err.append(str(e)))
            pg.goto(U + q); pg.wait_for_selector('#b-cnx'); return pg
        def connecter(pg):
            pg.click('.onglets [data-aller="v-compteur"]'); pg.click('#b-cnx'); pg.wait_for_selector('body[data-etat="connecte"]', timeout=20000)
        def parcours(pg):
            pg.click('.onglets [data-aller="v-parcours"]')
            attendre(pg, "document.getElementById('l-mes').innerText.includes('Londres')", 30); pg.wait_for_timeout(600)
        err_tot, csp_tot = [], []

        # 1. CSP : carte héros (Maptoolkit), Tracer, fond OpenFreeMap, carte construite dans le Worker
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg)
        pg.wait_for_timeout(4000)
        chk(pg.evaluate("document.getElementById('planif').classList.contains('avec-carte')"), 'carte héros Maptoolkit affichée sous la CSP')
        pg.set_input_files('#f-parcours', os.path.join(DONNEES, 'extrait.gpx')); pg.wait_for_timeout(1200)
        pg.locator('.lien-parcours', has_text='Saint-Ghislain').click(); pg.wait_for_timeout(4000)
        chk(pg.evaluate("!!document.querySelector('#t-carte canvas')"), 'Tracer : carte MapLibre affichée sous la CSP')
        fonds = pg.locator('#t-fonds button')
        if fonds.count() > 1:
            pg.click('#t-calques') if pg.locator('#t-calques').count() else None
            pg.evaluate("document.querySelectorAll('#t-fonds button')[1]?.click()"); pg.wait_for_timeout(3000)
        pg.click('#t-envoyer')
        attendre(pg, "/sur le compteur|interrompu|pas pu/.test(document.getElementById('envoi-msg').textContent)", 120)
        chk('Construite' in pg.inner_text('[data-e=carte] small') or 'Déjà prête' in pg.inner_text('[data-e=carte] small'),
            f"carte du compteur construite dans le Worker sous la CSP (« {pg.inner_text('[data-e=carte] small')} »)")
        chk(pg.inner_text('#envoi-fin') == 'Terminer' and pg.is_visible('#envoi-sans') and 'redémarre' in pg.inner_text('#envoi-msg'),
            f"fin d'envoi : « Terminer » (déconnexion) et « {pg.inner_text('#envoi-sans')} »")
        pg.screenshot(path=f'{out}/p01_envoi_terminer.png', animations='disabled')
        pg.click('#envoi-fin'); pg.wait_for_timeout(800)
        chk(pg.evaluate("document.body.dataset.etat") == 'off', '« Terminer » déconnecte le compteur (il recharge alors le parcours)')
        csp_tot += pg.evaluate('window.__csp || []'); err_tot += pg.err; c.close()

        # 2. Annuler pendant l'envoi de la carte : arrêt, message exact, pas marqué envoyé
        c = ctx(390, 844); pg = page(c); connecter(pg); parcours(pg)
        pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
        chk(pg.locator('#l-mes li', has_text='Londres').locator('button:has-text("Envoyer")').is_disabled(), 'pendant un envoi, les autres boutons « Envoyer » sont désactivés')
        attendre(pg, "document.querySelector('[data-e=bncarte]').dataset.etat === 'cours'", 90); pg.wait_for_timeout(600)
        pg.click('#envoi-fin'); pg.wait_for_timeout(600)
        t1 = pg.inner_text('[data-e=bncarte] small'); pg.wait_for_timeout(3000); t2 = pg.inner_text('[data-e=bncarte] small')
        marque = pg.evaluate("JSON.parse(localStorage.getItem('bikenav.parcours')).find(p => p.id === 'projet-aix').envoye")
        chk(t1 == t2 == 'Annulé' and ('incomplet' in pg.inner_text('#envoi-msg') or 'pas changé' in pg.inner_text('#envoi-msg')) and not marque,
            f"« Annuler » : envoi arrêté (« {t2} »), message « {pg.inner_text('#envoi-msg')} », marqué envoyé : {bool(marque)}")
        pg.screenshot(path=f'{out}/p02_envoi_annule.png', animations='disabled')
        csp_tot += pg.evaluate('window.__csp || []'); err_tot += pg.err; c.close()

        # 3. Carte introuvable (404) : rien n'est envoyé
        c = ctx(390, 844); c.route('**/parcours/*.bncarte', lambda r: r.fulfill(status=404, body='<html>404 Not Found</html>'))
        pg = page(c); connecter(pg); parcours(pg)
        pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click(); pg.wait_for_timeout(1500)
        cartes = pg.evaluate("[...globalThis.__disqueDemo.keys()].filter(k => k.endsWith('.bncarte')).length")
        chk(cartes == 0 and 'introuvable' in pg.inner_text('#toast') and pg.evaluate("document.getElementById('envoi').hidden"),
            f"carte du projet en 404 : rien envoyé, message « {pg.inner_text('#toast')} »")
        err_tot += pg.err; c.close()

        # 4. Mise à jour du firmware : confirmation (portrait et paysage), version plus ancienne
        for (w, h, n) in ((390, 844, 'p'), (844, 390, 'l')):
            c = ctx(w, h); pg = page(c); connecter(pg); pg.click('.onglets [data-aller="v-reglages"]')
            img = bytearray(4096); img[0:4] = bytes([0x3d, 0xb8, 0xf3, 0x96]); img[20], img[21] = 0, 9; img[22:24] = (2).to_bytes(2, 'little')
            open('/tmp/fw_0_9_2.bin', 'wb').write(img)
            pg.set_input_files('#f-maj', '/tmp/fw_0_9_2.bin'); pg.wait_for_timeout(800)
            chk(pg.is_visible('#conf') and '0.9.2' in pg.inner_text('#conf-titre') and 'Version actuelle du compteur : 0.' in pg.inner_text('#conf-texte') and 'sans retour arrière' in pg.inner_text('#conf-texte'),
                f"{n} : confirmation avant la mise à jour (« {pg.inner_text('#conf-titre')} »)")
            pg.screenshot(path=f'{out}/{n}03_maj_confirmation.png', animations='disabled')
            pg.click('#conf-non'); pg.wait_for_timeout(500)
            chk('annulée' in pg.inner_text('#m-maj') and pg.evaluate("getComputedStyle(document.querySelector('#p-maj i')).width") in ('0px', 'auto'), f'{n} : « Annuler » : rien envoyé')
            if n == 'p':
                img[21] = 5; open('/tmp/fw_0_5_2.bin', 'wb').write(img)
                pg.set_input_files('#f-maj', '/tmp/fw_0_5_2.bin'); pg.wait_for_timeout(600); pg.click('#conf-oui'); pg.wait_for_timeout(600)
                chk(pg.is_visible('#conf') and 'plus ancienne' in pg.inner_text('#conf-titre'), 'version plus ancienne : seconde confirmation demandée')
                pg.click('#conf-non'); pg.wait_for_timeout(400)
            err_tot += pg.err; c.close()

        # 5. Sortie en cours : refus d'envoi traduit, dernière sortie non envoyable
        c = ctx(390, 844); pg = page(c, '?demo&sortie'); connecter(pg)
        pg.click('.onglets [data-aller="v-sorties"]'); attendre(pg, "document.querySelectorAll('#l-sorties li').length >= 3", 20)
        pg.locator('#l-sorties li', has_text='2026-11-27_08h40').locator('button:not(.suppr)').click(); pg.wait_for_timeout(1500)
        chk('pas encore terminée' in pg.inner_text('#l-sorties'), 'sortie en cours : « pas encore terminée », rien envoyé ni enregistré')
        pg.screenshot(path=f'{out}/p04_sortie_en_cours.png', animations='disabled')
        parcours(pg); pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
        attendre(pg, "/incomplet|sur le compteur/.test(document.getElementById('envoi-msg').textContent)", 60)
        chk('sortie en cours' in pg.inner_text('[data-e=gpx] small') and 'groupe' not in pg.inner_text('#envoi'), f"envoi pendant une sortie : « {pg.inner_text('[data-e=gpx] small')} »")
        err_tot += pg.err; c.close()

        # 6. Strava : champ du secret masqué, « Oublier Strava »
        c = ctx(390, 844); pg = page(c); pg.click('.onglets [data-aller="v-reglages"]'); pg.click('#d-strava summary')
        pg.fill('#i-cid', '12345'); pg.fill('#i-csec', 'secret-essai'); pg.evaluate("localStorage.setItem('bikenav.strava', JSON.stringify({cid:'12345', csec:'secret-essai', refresh:'r'}))")
        chk(pg.get_attribute('#i-csec', 'type') == 'password', 'Client Secret masqué à la saisie')
        pg.click('#b-strava-oubli'); pg.wait_for_timeout(300)
        chk(pg.evaluate("localStorage.getItem('bikenav.strava')") is None and pg.input_value('#i-csec') == '', '« Oublier Strava » efface identifiants et jetons du téléphone')
        pg.screenshot(path=f'{out}/p05_strava.png', animations='disabled')
        csp_tot += pg.evaluate('window.__csp || []'); err_tot += pg.err; c.close()

        # 7. Paysage : fin d'envoi
        c = ctx(844, 390); pg = page(c); connecter(pg); parcours(pg)
        pg.locator('#l-mes li', has_text='Aix-la-Chapelle').locator('button:has-text("Envoyer")').click()
        attendre(pg, "document.getElementById('envoi-msg').textContent.includes('sur le compteur')", 120)
        r = pg.evaluate("(() => { const b = document.querySelector('#envoi .envoi-carte').getBoundingClientRect(); return [b.top, b.bottom, innerHeight]; })()")
        chk(r[0] >= 0 and r[1] <= r[2], f'paysage : fenêtre d\'envoi entière à l\'écran ({r})')
        pg.screenshot(path=f'{out}/l01_envoi_terminer.png', animations='disabled')
        csp_tot += pg.evaluate('window.__csp || []'); err_tot += pg.err; c.close()

        chk(not csp_tot, 'aucun blocage par la politique de sécurité' + (': ' + '; '.join(sorted(set(csp_tot))[:6]) if csp_tot else ''))
        chk(not err_tot, 'aucune erreur JavaScript' + (': ' + '; '.join(err_tot[:3]) if err_tot else ''))
        b.close()
finally:
    srv.terminate()
print(f'{ok} OK, {ko} échec(s)')
