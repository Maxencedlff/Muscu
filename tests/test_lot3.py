"""Lot 3 : architecture, navigation et accueil (critères d'acceptation du plan)."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures import *  # noqa
import fixtures
fixtures.REAL_ANIMATIONS = True   # vérifie des animations elles-mêmes : pas d'accélération (fixtures.FAST_ANIMATIONS)

LOT = 3
R = Results(LOT)
# Accueil : horloge figée un mercredi de mi-novembre, à l'heure de Paris. Sans elle, le 1er janvier, aucune séance
# « ce mois » ni « cette année » : la ligne des cumuls (.week__line) n'est pas affichée et le test attendait 30 s.
HOME_NOW = local_ms(2026, 11, 18, 18, 30, tz=PARIS)


def tag(device, theme):
    return f'{device}-{theme}'


def route(page):
    return page.evaluate('location.hash')



def tab(page, name):
    page.click(f'.tabbar [data-tab="{name}"]')
    settle(page)


def tabbar_top(page):
    return page.evaluate("document.querySelector('.tabbar').getBoundingClientRect().top")


def last_content_bottom(page):
    """Bas du dernier élément visible de la vue, une fois défilé tout en bas."""
    # Juste après un changement d'onglet, WebKit peut encore limiter le défilement (vue en
    # transition) : on redemande le bas jusqu'à l'atteindre vraiment, au lieu d'une attente fixe.
    for _ in range(30):
        page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
        settle(page)
        if page.evaluate('Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight) <= 1'):
            break
    return page.evaluate("""() => {
        let b = 0;
        for (const el of document.querySelectorAll('.view *')) {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            if (r.height > 0 && r.width > 0 && cs.visibility !== 'hidden' && cs.position !== 'fixed' && !el.closest('.navbar')) b = Math.max(b, r.bottom);
        }
        return b; }""")


def heights_while_scrolling(page):
    """Hauteur du document au départ puis à chaque demi-écran d'un défilement jusqu'en bas (remonte ensuite).
    Elle ne doit pas bouger : une liste qui grandit en route (sections en content-visibility: auto, rendues
    à leur arrivée à l'écran avec une hauteur estimée avant) arrête le défilement trop tôt, et le bas de la
    liste reste caché sous la mini-barre et la tab bar."""
    return page.evaluate("""async () => {
        const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const root = document.documentElement, hs = [root.scrollHeight];
        for (let y = innerHeight / 2; y < root.scrollHeight; y += innerHeight / 2) {
            scrollTo(0, y); await frames(); hs.push(root.scrollHeight);
        }
        scrollTo(0, 0); await frames();
        return hs; }""")


# ─────────────────────────────────────────────────────────────

def t_home(bench, eng, dev, theme):
    with bench.frozen_page(HOME_NOW, eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json(now_ms=HOME_NOW))
        t = tag(dev, theme)
        R.check(page.locator('.view.dashboard').count() == 1, f'{t} accueil affiché')
        tabs = page.locator('.tabbar [role="tab"]')
        R.check(tabs.count() == 5, f'{t} tab bar : 5 onglets')
        labels = tabs.all_inner_texts()
        R.check([l.strip() for l in labels] == ['Entraînement', 'Historique', 'Progrès', 'Programme', 'Social'], f'{t} libellés des onglets {labels}')
        hs = [tabs.nth(i).bounding_box()['height'] for i in range(tabs.count())]
        R.check(min(hs) >= 44, f'{t} onglets >= 44 pt ({hs})')
        R.check(page.locator('.tabbar [aria-selected="true"]').inner_text().strip() == 'Entraînement', f'{t} onglet actif = Entraînement')
        R.check(page.locator('.header-actions').count() == 0, f'{t} plus de .header-actions')
        btn = page.locator('.hero__btn')
        R.check(btn.inner_text().strip() == 'Démarrer' and btn.get_attribute('aria-label') == 'Démarrer Pousser', f'{t} carte « Démarrer » ({btn.inner_text()})')
        R.check(page.locator('.hero__name').inner_text().strip() == 'Pousser', f'{t} grand titre en clair « Pousser »')
        box = btn.bounding_box()
        R.check(box['y'] + box['height'] <= tabbar_top(page), f'{t} « Démarrer » visible sans défiler')
        info = page.locator('.hero__info').inner_text()
        R.check('exercices' in info and 'Dernière fois : ' in info, f'{t} « {info} »')
        R.check(page.locator('.hero [class*="badge"]').count() == 0, f'{t} pas de pastille « Prête » en double avec « Ensuite »')
        R.check(page.locator('#app .hero__btn, #app .btn--primary').count() == 1, f'{t} Démarrer : seul bouton plein')
        cells = page.locator('.home-cell[data-action="session-actions"]')
        R.check(cells.count() == 2 and page.inner_text('.home-list__title').strip().upper() == 'AUTRES SÉANCES', f'{t} 2 autres séances dans « Autres séances »')
        R.check(all(cells.nth(i).bounding_box()['height'] >= 44 for i in range(cells.count())), f'{t} cellules de 44 pt au moins')
        # Cartes séances : la prochaine et les autres illustrées par la vignette du groupe principal (Bibliothèque),
        # images décoratives ; VoiceOver lit le texte affiché (nom, infos, état), sans aria-label qui le tronquerait
        art = page.evaluate("""() => [...document.querySelectorAll('.hero .hero__thumb, .home-list .home-cell__img')].map(i => ({
            src: i.getAttribute('src'), alt: i.getAttribute('alt'), hidden: i.getAttribute('aria-hidden'), shown: i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width > 40 }))""")
        R.check(len(art) == 3 and all(a['src'].startswith('img/muscles/') and a['alt'] == '' and a['hidden'] == 'true' and a['shown'] for a in art), f'{t} séances illustrées, images décoratives {art}')
        R.check(page.get_attribute('.hero .hero__thumb', 'src') == 'img/muscles/pectoraux.webp', f'{t} Push : vignette des pectoraux')
        cards = [{'name': cells.nth(i).locator('.home-cell__name').inner_text(), 'text': ' '.join(cells.nth(i).inner_text().split()), 'aria': cells.nth(i).get_attribute('aria-label')} for i in range(cells.count())]
        R.check(sorted(c['name'] for c in cards) == ['Jambes', 'Tirer'] and all(c['aria'] is None and 'exercices' in c['text'] and ('Prête' in c['text'] or 'En cours' in c['text']) for c in cards),
                f'{t} cartes Pull et Legs : nom, infos et « Prête » ou « Prête dans… » lus par VoiceOver {cards}')
        week = page.locator('.week')
        R.check(page.locator('.rings').count() == 0 and week.count() == 1, f'{t} une seule carte « Cette semaine », plus d\'anneaux')
        R.check(page.locator('.week__day').count() == 7 and page.locator('.week__letter').all_inner_texts() == list('LMMJVSD'), f'{t} 7 jours')
        R.check(page.locator('.week__dot').evaluate_all('ds => ds.every(d => !d.textContent.trim())'), f'{t} pastilles sans lettre')
        # Jours faits : pastille pleine avec une coche (le sens ne tient pas à la couleur seule) ; aujourd'hui : contour
        dots = page.evaluate("""() => [...document.querySelectorAll('.week__dot')].map(d => ({ done: d.classList.contains('week__dot--done'),
            today: d.classList.contains('week__dot--today'), check: !!d.querySelector('.icon--checkmark'), w: d.getBoundingClientRect().width }))""")
        ws = page.evaluate('weekStats()')
        R.check([d['done'] for d in dots] == [len(x) > 0 for x in ws['days']] and all(d['check'] == d['done'] for d in dots) and sum(d['today'] for d in dots) == 1 and min(d['w'] for d in dots) >= 20, f'{t} pastilles : faites cochées, aujourd\'hui marqué, 20 px au moins {dots}')
        green = page.evaluate("""() => { const d = document.querySelector('.week__dot--done'); if (!d) return null; const p = document.createElement('i');
            p.style.color = 'var(--check-on)'; document.body.appendChild(p); const g = getComputedStyle(p).color; p.remove(); return getComputedStyle(d).backgroundColor === g; }""")
        R.check(green is not False, f'{t} jour fait : le vert de « fait », comme une série validée')
        count = page.inner_text('.week__count').replace('\u00a0', ' ')
        R.check(count == f"{ws['count']} sur {page.evaluate('weeklyGoal()')}", f'{t} « {count} »')
        line = page.locator('.week__line')
        R.check(any(w in line.inner_text() for w in ('ce mois', 'cette année')) and 'affil' not in page.inner_text('.week') and line.bounding_box()['height'] < 24, f'{t} cumuls du mois et de l\'année sur une ligne')
        # Intitulé VoiceOver lu dans le contenu (titre affiché + détail masqué), sans aria-label (WCAG 2.5.3)
        aria = week.evaluate("b => [...b.querySelectorAll('.home-card__title, .sr-text')].map(e => e.textContent).join('')")
        R.check(week.get_attribute('aria-label') is None and aria.startswith('Cette semaine : ') and 'sur' in aria, f'{t} VoiceOver : {aria!r}')
        R.check(page.locator('.dashboard .navbar [data-action="go-settings"] .icon').count() == 1, f'{t} sans compte : la roue des Réglages')
        n_ex = page.evaluate("prog().exercises.push.length")
        R.check(page.locator('.hero .targets__row').count() == n_ex and page.locator('.targets__more').count() == 0,
                f'{t} « À battre aujourd\'hui » dans la carte : les {n_ex} exercices, plus de « et N autres » (23/11)')
        # Cible en gras, gain « ↑ 1 rep » (flèche et texte, sans « + »), dernière fois en gris dessous
        row = page.locator('.targets__row').first
        gain, before = row.locator('.targets__gain'), row.locator('.targets__before')
        R.check(gain.locator('.icon--arrow-up').count() == 1 and '+' not in gain.inner_text() and ('rep' in gain.inner_text() or 'kg' in gain.inner_text()), f'{t} gain « {gain.inner_text()} »')
        R.check(before.inner_text().startswith('avant ') and before.evaluate('e => getComputedStyle(e).color') != row.locator('.targets__target').evaluate('e => getComputedStyle(e).color'), f'{t} dernière fois en gris « {before.inner_text()} »')
        edit = page.locator('.hero [data-action="go-editor"]')
        R.check(edit.count() == 1, f'{t} « Modifier » une seule fois dans la carte ({edit.count()})')
        # Ordre de lecture = ordre affiché (WCAG 1.3.2) : Démarrer avant les cibles sur tous les écrans,
        # dans le HTML comme à l'écran (heroBtnSpot, js/features/dashboard.js : même place en sombre et en clair)
        order = page.evaluate("""() => { const b = document.querySelector('.hero__btn'), g = document.querySelector('.hero .targets');
            const ty = g.getBoundingClientRect().top, by = b.getBoundingClientRect().top;
            return { dom: !!(g.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING), seen: ty < by,
                     css: getComputedStyle(b).order + '/' + getComputedStyle(g).order, h: innerHeight }; }""")
        R.check(not order['dom'] and not order['seen'] and order['css'] == '0/0', f'{t} Démarrer avant les cibles, dans le HTML comme à l\'écran {order}')
        eb = edit.bounding_box()
        R.check(edit.inner_text().strip() == 'Modifier la séance' and eb['width'] >= 44 and eb['height'] >= 44, f'{t} « Modifier la séance » : 44 pt {eb}')
        # Noms coupés seulement entre deux mots, titre entier (iPhone SE compris)
        tg = page.evaluate("""() => { const t = document.querySelector('.targets__title');
            const names = [...document.querySelectorAll('.targets__name')];
            return { wrap: names.map(e => getComputedStyle(e).overflowWrap + '/' + getComputedStyle(e).wordBreak),
                     narrow: names.filter(e => e.getBoundingClientRect().width < 100).length,
                     title: t.scrollWidth <= t.clientWidth + 1 }; }""")
        R.check(tg['title'] and not tg['narrow'] and all(w.split('/')[0] != 'anywhere' and w.split('/')[1] != 'break-all' for w in tg['wrap']), f'{t} « À battre » : noms coupés entre deux mots, titre entier {tg}')
        R.check(page.locator('.streak-badge, .order-badge, .card__cooldown, .prog-pill').count() == 0, f'{t} anciens badges retirés')
        shot(page, LOT, f'accueil-{t}')
        # Feuille d'actions d'une cellule, puis « Voir les exercices » dans une feuille modale
        cells.first.click(); settle(page)
        acts = page.locator('.ios-dialog__btn').all_inner_texts()
        R.check('Démarrer' in acts and 'Voir les exercices' in acts and 'Annuler' in acts, f'{t} feuille d\'actions {acts}')
        tap_dialog(page, 'Voir les exercices')
        sh = page.locator('.sheet[role="dialog"][aria-modal="true"]')
        R.check(sh.count() == 1 and sh.locator('.sheet-list__row').count() == 5, f'{t} feuille « Voir les exercices »')
        shot(page, LOT, f'feuille-{t}')
        page.click('.sheet__btn--confirm'); settle(page)
        R.check(page.locator('.sheet-root').count() == 0, f'{t} feuille fermée par OK')
        # Toutes les séances en récupération : « Démarrer quand même »
        d = ppl_v2_today(now_ms=HOME_NOW)
        now = page.evaluate('Date.now()')
        for k in ('push', 'pull', 'legs'):
            d['programmes']['ppl']['timers'][k] = now - 3600_000 * {'push': 58, 'pull': 30, 'legs': 2}[k]
        seed(page, theme, json.dumps(d, ensure_ascii=False))
        R.check(page.locator('.hero__btn').inner_text().strip() == 'Démarrer quand même', f'{t} séance pas prête : « Démarrer quand même »')
        wait = page.locator('.hero__wait').inner_text()
        R.check('Prochaine séance prête dans 14 h' in wait, f'{t} « {wait} »')
        R.check(not any(ch.isdigit() and ':' in wait for ch in wait), f'{t} pas de secondes')
        shot(page, LOT, f'accueil-recup-{t}')
        R.check(not page.errors, f'{t} accueil : aucune erreur JS {page.errors}')


def t_back_stack(bench, eng, dev, theme):
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        t = tag(dev, theme)
        R.check(route(page) == '#train', f'{t} démarrage sur #train ({route(page)})')
        tab(page, 'history')
        R.check(page.locator('.view.history').count() == 1 and route(page) == '#history', f'{t} onglet Historique')
        shot(page, LOT, f'historique-{t}')
        # Fusion : la liste ouvre le détail de la séance (lot 5), plus le crayon
        page.locator('[data-action="open-history"]').first.click(); settle(page)
        R.check(page.locator('.view.history-detail').count() == 1, f'{t} Historique › séance')
        page.go_back(); settle(page)
        R.check(page.locator('.view.history').count() == 1, f'{t} retour système → Historique')
        page.go_back(); settle(page)
        R.check(page.locator('.view.dashboard').count() == 1 and route(page) == '#train', f'{t} 2e retour → Entraînement')
        # Pile conservée par onglet ; toucher l'onglet actif revient à la racine
        page.click('[data-action="go-settings"]'); settle(page)
        # Règle unique du retour (fitBackLabel), celle d'iOS : titre de l'écran précédent s'il laisse 8 pt avant le titre
        # (décalé vers la droite s'il y a la place), sinon « Retour », sinon chevron seul ; l'aria-label garde le nom de l'écran
        back = page.evaluate("""() => { const b = document.querySelector('.navbar__back'), l = b.querySelector('.navbar__back-label');
            const ti = document.querySelector('.navbar__title'), r = document.createRange(); r.selectNodeContents(ti);
            const shown = !!l.offsetParent, text = l.textContent;
            const gap = shown ? Math.round(r.getBoundingClientRect().left - (l.getBoundingClientRect().left + l.scrollWidth)) : null;
            const bar = b.closest('.navbar__bar').getBoundingClientRect(), tr = r.getBoundingClientRect();
            return { aria: b.getAttribute('aria-label'), shown, text, gap, cut: l.scrollWidth > l.clientWidth + 1, inBar: tr.right <= bar.right }; }""")
        R.check(back['aria'] == 'Retour : Entraînement' and (not back['shown'] or (back['gap'] >= 8 and not back['cut'] and back['text'] in ('Entraînement', 'Retour'))) and back['inBar'],
                f'{t} retour « ‹ Entraînement », sinon « ‹ Retour », sinon chevron seul (8 pt avant le titre) {back}')
        if dev == 'iPhone 13':   # panel Apple du 08/11 : « Entraînement » tient au-dessus de « Réglages »
            R.check(back['text'] == 'Entraînement', f'{t} iPhone 13 : « ‹ Entraînement » et non « ‹ Retour » {back}')
        tab(page, 'progress')
        R.check(page.locator('.view.stats').count() == 1, f'{t} onglet Progrès')
        tab(page, 'train')
        R.check(page.locator('.view.settings-view').count() == 1, f'{t} pile de l\'onglet conservée')
        tab(page, 'train')
        R.check(page.locator('.view.dashboard').count() == 1, f'{t} onglet actif touché → racine')
        tab(page, 'program')
        R.check(page.locator('.view.my-programmes').count() == 1 and page.locator('.navbar__large').inner_text() == 'Programmes', f'{t} onglet Programme')
        page.click('.navbar [data-action="go-settings"]'); settle(page)
        R.check(page.locator('.view.settings-view').count() == 1, f'{t} Programme › Réglages')
        page.click('[data-action="back"]'); settle(page)
        R.check(page.locator('.view.my-programmes').count() == 1, f'{t} bouton retour → Programme')
        R.check(not page.errors, f'{t} pile : aucune erreur JS {page.errors}')


def t_scroll(bench, eng, dev, theme):
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        t = tag(dev, theme)
        tab(page, 'history')
        # Fusion : historique paginé par 3 mois (lot 5), donc plus court
        page.evaluate('window.scrollTo(0, 900)'); settle(page)
        y0 = page.evaluate('scrollY')
        R.check(abs(y0 - 900) <= 2, f'{t} historique défilé à 900 ({y0})')
        # Un bouton de modification visible à l'écran
        page.evaluate("""() => { const top = document.querySelector('.navbar').getBoundingClientRect().bottom;
            const bottom = document.querySelector('.tabbar').getBoundingClientRect().top;
            const b = [...document.querySelectorAll('[data-action="open-history"]')]
            .find(b => { const r = b.getBoundingClientRect(); return r.top > top && r.bottom < bottom; }); b.click(); }""")
        settle(page)
        R.check(page.locator('.view.history-detail').count() == 1 and page.evaluate('scrollY') == 0, f'{t} écran suivant affiché en haut')
        page.click('.navbar [data-action="back"]'); settle(page)
        y1 = page.evaluate('scrollY')
        R.check(page.locator('.view.history').count() == 1 and abs(y1 - 900) <= 2, f'{t} retour : scrollY restauré ({y1})')
        # Fusion : ▲▼ remplacés par le mode Modifier (lot 5) ; micro-action = basculer Modifier/OK
        tab(page, 'program')
        open_active_programme(page)
        page.locator('[data-action="open-prog-session"]').first.click(); settle(page)
        page.evaluate('window.scrollTo(0, 30)'); settle(page)
        y2 = page.evaluate('scrollY')
        page.click('[data-action="toggle-edit-mode"]'); settle(page)
        y3 = page.evaluate('scrollY')
        # Le mode Modifier retire « Ajouter un exercice » : la page peut raccourcir sous la position gardée
        y_max = page.evaluate('document.documentElement.scrollHeight - innerHeight')
        R.check(y3 == min(y2, y_max), f'{t} micro-action : scrollY inchangé ({y2} → {y3}, max {y_max})')
        tab(page, 'program')
        # La tab bar ne recouvre jamais le dernier élément
        for name in ('train', 'history', 'progress', 'program'):
            tab(page, name)
            b = last_content_bottom(page)
            R.check(b <= tabbar_top(page) + 0.5, f'{t} {name} : dernier élément au-dessus de la tab bar ({b:.0f} / {tabbar_top(page):.0f})')
        R.check(not page.errors, f'{t} défilement : aucune erreur JS {page.errors}')


def t_live(bench, eng, dev, theme):
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        t = tag(dev, theme)
        page.click('[data-action="start-session"][data-cat="push"]'); settle(page)
        R.check(page.locator('.view.session').count() == 1 and route(page) == '#train/session', f'{t} séance ouverte ({route(page)})')
        R.check(page.locator('.tabbar').is_hidden(), f'{t} tab bar masquée pendant la séance')
        down = page.locator('.view.session [data-action="back"]')
        R.check(down.get_attribute('aria-label') == 'Réduire la séance', f'{t} chevron « Réduire la séance »')
        shot(page, LOT, f'seance-{t}')
        page.locator('[data-action="validate-set"]').first.click(); settle(page)
        if page.locator('.rest-overlay [data-action="minimize-rest"]').count():
            page.click('.rest-overlay [data-action="minimize-rest"]'); settle(page)
        down.click(); settle(page)
        live = page.locator('.livebar')
        R.check(page.locator('.view.dashboard').count() == 1 and live.is_visible(), f'{t} mini-barre sur l\'accueil')
        R.check('Push' in live.inner_text() and '1/21' in live.inner_text(), f'{t} mini-barre « {live.inner_text()} »')
        R.check(page.locator('.hero__btn').inner_text().strip() == 'Reprendre' and 'En cours' in page.locator('.hero__info').inner_text(), f'{t} accueil : « Reprendre »')
        # Séance en cours : pas de cibles, « Modifier les exercices » reste accessible sous le bouton
        ed = page.locator('.hero [data-action="go-editor"]')
        R.check(page.locator('.hero .targets').count() == 0 and ed.count() == 1 and ed.inner_text().strip() == 'Modifier les exercices'
                and ed.bounding_box()['height'] >= 44, f'{t} séance en cours : « Modifier les exercices » ({ed.count()})')
        R.check(live.bounding_box()['height'] == 56, f'{t} mini-barre 56 px')
        shot(page, LOT, f'minibarre-{t}')
        for name in ('history', 'progress', 'program'):
            tab(page, name)
            R.check(live.is_visible(), f'{t} mini-barre visible dans {name}')
            lb = live.bounding_box(); tt = tabbar_top(page)
            R.check(lb['y'] + lb['height'] <= tt, f'{t} mini-barre au-dessus de la tab bar ({name})')
            if name == 'history':
                hs = heights_while_scrolling(page)
                R.check(len(set(hs)) == 1, f'{t} history : hauteur fixe pendant le défilement, bas jamais caché sous la mini-barre ({sorted(set(hs))})')
            b = last_content_bottom(page)
            R.check(b <= lb['y'] + 0.5, f'{t} {name} : contenu non masqué par la mini-barre ({b:.0f} / {lb["y"]:.0f})')
        live.click(); settle(page)
        R.check(page.locator('.view.session').count() == 1, f'{t} tap mini-barre → séance')
        page.go_back(); settle(page)
        R.check(page.locator('.view.my-programmes').count() == 1 and live.is_visible(), f'{t} retour système depuis la séance → onglet d\'origine')
        R.check(not page.errors, f'{t} séance : aucune erreur JS {page.errors}')


def t_dirty(bench, eng, dev, theme):
    with bench.page(eng, dev, theme) as page:
        seed(page, theme, ppl_v2_today_json())
        t = tag(dev, theme)
        tab(page, 'history')
        page.locator('[data-action="open-history"]').first.click(); settle(page)
        page.locator('[data-action="edit-session"]').first.click(); settle(page)
        r = page.locator('[data-action="add-reps"]').first
        r.fill('7')
        R.check(page.evaluate("sessionStorage.getItem('ppl_add_draft') !== null"), f'{t} brouillon gardé dans sessionStorage')
        page.click('[data-action="cancel-add-session"]'); settle(page)
        acts = page.locator('.ios-dialog__btn').all_inner_texts()
        R.check(acts == ['Ignorer les modifications', 'Continuer la modification'], f'{t} feuille « Ignorer les modifications » {acts}')
        shot(page, LOT, f'ignorer-{t}')
        tap_dialog(page, 'Continuer la modification')
        R.check(page.locator('.view.add-session').count() == 1, f'{t} « Continuer » garde l\'écran')
        page.click('[data-action="cancel-add-session"]'); settle(page)
        tap_dialog(page, 'Ignorer les modifications'); settle(page)
        # Fusion : on entre par le détail de la séance (lot 5), « Ignorer » y ramène
        R.check(page.locator('.view.history-detail').count() == 1, f'{t} « Ignorer » → écran précédent')
        R.check(page.evaluate("sessionStorage.getItem('ppl_add_draft')") is None, f'{t} brouillon effacé')
        R.check(not page.errors, f'{t} modifications : aucune erreur JS {page.errors}')


# Animations de transition d'écran en cours (View Transitions ou glissement)
VT_COUNT = """document.getAnimations().filter(a => String(a.effect && a.effect.pseudoElement || '').includes('view-transition')).length
    + (document.documentElement.dataset.navDir ? 1 : 0)"""


def t_motion(bench, eng, dev, theme):
    with bench.page(eng, dev, theme, reduced_motion='reduce') as page:
        page.add_init_script('window.__pplTransitions = true')
        seed(page, theme, ppl_v2_today_json())
        t = tag(dev, theme)
        page.click('.tabbar [data-tab="history"]')
        n = page.evaluate(VT_COUNT)
        R.check(n == 0, f'{t} mouvement réduit : aucune animation ({n})')
        page.locator('[data-action="open-history"]').first.click()
        n = page.evaluate(VT_COUNT)
        R.check(n == 0 and page.locator('.view.history-detail').count() == 1, f'{t} mouvement réduit : écran empilé sans animation ({n})')
    with bench.page(eng, dev, theme) as page:
        page.add_init_script('window.__pplTransitions = true')
        seed(page, theme, ppl_v2_today_json())
        if page.evaluate("typeof document.startViewTransition === 'function'"):
            page.click('.tabbar [data-tab="history"]'); settle(page)
            page.locator('[data-action="open-history"]').first.click()
            until(page, "() => document.documentElement.dataset.navDir === 'push'", 3000)   # pendant la transition
            R.check(page.evaluate("document.documentElement.dataset.navDir") == 'push', f'{t} transition « push » jouée')
            settle(page)


# ─────────────────────────────────────────────────────────────
#  Tests uniques

def o_restore(bench):
    with bench.page('chromium', 'Pixel 7', 'dark') as page:
        seed(page, 'dark', ppl_v2_today_json(), active=old_active_session())
        R.check(route(page) == '#train/session' and page.locator('.view.session').count() == 1, f'restauration : #train/session ({route(page)})')
        page.go_back(); settle(page)
        R.check(page.locator('.view.dashboard').count() == 1 and page.locator('.livebar').is_visible(), 'restauration : retour système → accueil + mini-barre')
        R.check(page.evaluate('location.pathname') == '/', 'restauration : l\'app ne se ferme pas')
        # Fin de séance : plus de séance dans la pile, retour sans écran fantôme
        page.click('.livebar'); settle(page)
        page.click('[data-action="finish-session"]'); settle(page)
        tap_dialog(page, 'Enregistrer la séance'); settle(page)
        # Fusion : le bilan du lot 4 s'intercale (Entraînement › Bilan), sans tab bar
        R.check(page.locator('.view.summary').count() == 1 and route(page) == '#train/summary' and page.locator('.tabbar').is_hidden(), f'fin de séance : bilan ({route(page)})')
        page.click('[data-action="summary-done"]'); settle(page)
        R.check(page.locator('.view.dashboard').count() == 1 and page.locator('.livebar').is_hidden(), 'fin de séance : accueil sans mini-barre')
        page.go_forward(); settle(page)
        R.check(page.locator('.view.session').count() == 0, 'fin de séance : avancer ne rouvre pas une séance close')
        R.check(not page.errors, f'restauration : aucune erreur JS {page.errors}')


def o_edge_swipe(bench):
    for eng, dev in (('chromium', 'Pixel 7'), ('webkit', 'iPhone 13')):
        with bench.page(eng, dev, 'light') as page:
            page.add_init_script("Object.defineProperty(navigator, 'standalone', { get: () => true })")
            seed(page, 'light', ppl_v2_today_json())
            page.click('[data-action="go-settings"]'); settle(page)
            ok = page.evaluate("""async () => {
                try { new Touch({ identifier: 0, target: document.body, clientX: 0, clientY: 0 }); } catch (e) { return 'no-touch'; }
                const mk = x => new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 300 });
                const fire = (type, x) => document.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [mk(x)], changedTouches: [mk(x)], bubbles: true }));
                fire('touchstart', 6);
                for (let x = 20; x <= 260; x += 40) { fire('touchmove', x); await new Promise(r => setTimeout(r, 30)); }
                const mid = !!document.querySelector('.edge-layer');
                fire('touchend', 260);
                return mid ? 'ok' : 'no-layer';
            }""")
            if ok == 'no-touch':
                print(f'  ({dev} : TouchEvent indisponible, geste non testé)')
                continue
            settle(page)
            R.check(ok == 'ok', f'{dev} geste de bord : écran précédent dessous ({ok})')
            R.check(page.locator('.view.dashboard').count() == 1 and route(page) == '#train', f'{dev} geste de bord → retour')
            R.check(not page.errors, f'{dev} geste : aucune erreur JS {page.errors}')


def o_home_type_xl(bench):
    """Très grands caractères (type-xl) sur iPhone SE, séance pas prête : « Démarrer quand même » avant les cibles
    dans le HTML (ordre de lecture = ordre affiché) et visible sans défiler ; séance vide : lien vers l'éditeur."""
    with bench.page('webkit', 'iPhone SE', 'dark') as page:
        d = ppl_v2_today()
        page.goto(BASE_URL + 'manifest.json')
        now = page.evaluate('Date.now()')
        for k in ('push', 'pull', 'legs'):
            d['programmes']['ppl']['timers'][k] = now - 3600_000 * {'push': 58, 'pull': 30, 'legs': 2}[k]
        seed(page, 'dark', json.dumps(d, ensure_ascii=False))
        # Taille normale, 568 pt de haut (< 600) : Démarrer avant les cibles, après les infos
        R.check(page.evaluate("""() => { const b = document.querySelector('.hero__btn');
            return !!(b.compareDocumentPosition(document.querySelector('.hero .targets')) & Node.DOCUMENT_POSITION_FOLLOWING)
                && !!(document.querySelector('.hero__info').compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }"""),
            'petite hauteur : Démarrer entre les infos et les cibles')
        page.add_style_tag(content='html { font-size: 28px !important; }')
        page.evaluate("window.dispatchEvent(new Event('resize'))")
        settle(page)
        btn = page.locator('.hero__btn')
        g = page.evaluate("""() => { const b = document.querySelector('.hero__btn'), t = document.querySelector('.hero .targets');
            const r = b.getBoundingClientRect();
            return { xl: document.documentElement.classList.contains('type-xl'), top: r.top, bottom: r.bottom, scroll: scrollY,
                     tabbar: document.querySelector('.tabbar').getBoundingClientRect().top,
                     first: !!t && !!(b.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING), css: getComputedStyle(b).order,
                     underName: b.previousElementSibling?.classList.contains('hero__name'),
                     fits: (() => { const g = document.createRange(); g.selectNodeContents(b); const t = g.getBoundingClientRect();
                                    return t.top >= r.top - 1 && t.bottom <= r.bottom + 1; })() }; }""")
        R.check(g['xl'] and btn.inner_text().strip() == 'Démarrer quand même', f'type-xl : « Démarrer quand même » ({btn.inner_text()!r}, {g})')
        R.check(g['scroll'] == 0 and g['top'] >= 0 and g['bottom'] <= g['tabbar'] and g['fits'], f'type-xl iPhone SE : « Démarrer quand même » visible sans défiler {g}')
        R.check(g['first'] and g['underName'] and g['css'] == '0', f'type-xl : Démarrer sous le nom dans le HTML, sans CSS order {g}')
        # Texte agrandi : plus de vignettes, rien de coupé (ni nom de séance, ni nom d'exercice, ni état), pas de défilement horizontal
        xl = page.evaluate("""() => {
            const imgs = [...document.querySelectorAll('.hero__thumb, .home-cell__img')].filter(i => getComputedStyle(i).display !== 'none');
            const cut = [...document.querySelectorAll('.hero__text > *, .home-cell__name, .home-cell__sub, .home-cell__status, .targets__name, .targets__target, .targets__before')]
                .filter(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map(e => e.className);
            return { imgs: imgs.length, cut, hscroll: document.documentElement.scrollWidth > innerWidth }; }""")
        R.check(xl['imgs'] == 0 and not xl['cut'] and not xl['hscroll'], f'type-xl : sans image, rien de coupé {xl}')
        shot(page, LOT, 'accueil-type-xl-recup-iPhone_SE')
        # Séance sans exercice : pas de cibles, le lien vers l'éditeur reste
        c = page.evaluate("(() => { const c = nextSessionCat(sessionKeys()); prog().exercises[c] = []; save(); render(); return c; })()")
        settle(page)
        ed = page.locator('.hero [data-action="go-editor"]')
        R.check(page.evaluate("nextSessionCat(sessionKeys())") == c and page.locator('.hero .targets').count() == 0
                and ed.count() == 1 and ed.get_attribute('data-cat') == c, f'séance vide ({c}) : « Modifier les exercices » ({ed.count()})')
        R.check(not page.errors, f'type-xl : aucune erreur JS {page.errors[:2]}')


TESTS = [t_home, t_back_stack, t_scroll, t_live, t_dirty, t_motion]

if __name__ == '__main__':
    run_main(R, TESTS, once=[o_restore, o_edge_swipe, o_home_type_xl])
