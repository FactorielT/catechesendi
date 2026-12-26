/* CATECHESENDI — confort sur téléphone : barre d'accès rapide, dates jour / mois / année, formulaires en étapes.
   Chargé en dernier. Si ce fichier manque, les pages fonctionnent comme avant. */
(function () {
  "use strict";
  var M = window.matchMedia("(max-width:700px)"), D = document, B = D.body;
  var app = typeof FMAP !== "undefined", publicApp = app && PUBLIC, id = function (i) { return D.getElementById(i); };
  var fichier = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "") || "index";
  var vitrine = fichier === "index" || fichier === "inscription";
  var IC = {
    accueil: '<path d="M3 11l9-8 9 8M5.500 9.500V20h13V9.500M10 20v-6h4v6"/>', nouveau: '<circle cx="10" cy="8" r="4"/><path d="M3 20c.8-3.800 3.500-6 7-6 1.500 0 2.800.4 4 1.100M18 14v6M15 17h6"/>',
    ancien: '<circle cx="11" cy="11" r="7"/><path d="M20.500 20.500L16 16"/>', verifier: '<path d="M9 3h6v3H9zM15 4.500h3V21H6V4.500h3M9 13l2.300 2.300L15.500 11"/>',
    appeler: '<path d="M5 4h4l1.500 5-2.200 1.600a12 12 0 0 0 5.100 5.100L15 13.500l5 1.500v4a1.500 1.500 0 0 1-1.600 1.500C11 20 4 13 3.500 5.600A1.500 1.500 0 0 1 5 4z"/>', fleche: '<path d="M9 5l7 7-7 7"/>' };
  function svg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + IC[k] + "</svg>"; }

  // ---------- barre du bas et accès rapides (pages du site uniquement)
  if (vitrine || (app && SITE)) {
    var tel = "+2250140310000"; try { var K = JSON.parse(localStorage.getItem("ktsite") || "null"); if (K && K.tel1) tel = K.tel1.replace(/[^\d+]/g, ""); } catch (e) {}
    var nav = D.createElement("nav"); nav.className = "kt-bar"; nav.setAttribute("aria-label", "Accès rapides");
    [["Accueil", "index.html", "accueil"], ["Nouveau", "preinscription.html", "nouveau"], ["Ancien", "preinscription-ancien.html", "ancien"], ["Vérifier", "verification-inscription.html", "verifier"], ["Appeler", "tel:" + tel, "appeler"]].forEach(function (x) {
      var a = D.createElement("a"); a.href = x[1]; a.innerHTML = svg(x[2]); a.append(x[0]); if (x[1] === fichier + ".html") { a.className = "on"; a.setAttribute("aria-current", "page"); } nav.appendChild(a);
    });
    B.appendChild(nav); B.classList.add("kt-nav");
    var champ = function (e) { return e && /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/^(radio|checkbox|button|submit|file)$/.test(e.type); };
    D.addEventListener("focusin", function (e) { if (champ(e.target)) B.classList.add("kt-saisie"); });
    D.addEventListener("focusout", function () { setTimeout(function () { if (!champ(D.activeElement)) B.classList.remove("kt-saisie"); }, 120); });
    // l'accès de l'équipe passe de l'en-tête au menu
    if (app) { var li = D.createElement("li"), q = D.createElement("a"); li.className = "kt-eq"; q.href = SITE.links.con; q.target = "_top"; q.textContent = "Espace équipe catéchèse"; li.appendChild(q); id("tnl").appendChild(li); }
    else { var nl = id("nav-links"), md = nl && nl.querySelector("a"); if (md) { var c = D.createElement("a"); c.href = "connexion.html"; c.textContent = "Espace équipe catéchèse"; c.setAttribute("style", (md.getAttribute("style") || "").replace(/box-shadow:[^;]+/, "").replace("display: flex", "")); c.className = "kt-eq"; nl.appendChild(c); } }
  }
  if (fichier === "index" && D.querySelector(".ticker")) {
    var y = (window.KT_PUBCFG || {}).cur || "", s = D.createElement("section"); s.className = "kt-rapide"; s.setAttribute("aria-label", "Démarches");
    s.innerHTML = "<h2></h2>"; s.firstChild.textContent = "Inscription catéchèse" + (y ? " " + y : "");
    [["preinscription.html", "nouveau", "Je suis nouveau", "Première inscription à la paroisse", "p"], ["preinscription-ancien.html", "ancien", "Je suis déjà venu", "Retrouver ma fiche et me réinscrire", ""], ["verification-inscription.html", "verifier", "Vérifier mon inscription", "Voir si elle est validée, avoir ma fiche", ""]].forEach(function (x) {
      var a = D.createElement("a"); a.href = x[0]; if (x[4]) a.className = x[4]; a.innerHTML = '<span class="r">' + svg(x[1]) + "</span><span><b></b><small></small></span>" + svg("fleche"); a.querySelector("b").textContent = x[2]; a.querySelector("small").textContent = x[3]; s.appendChild(a);
    });
    D.querySelector(".ticker").after(s);
  }
  if (!publicApp || !M.matches) return;

  // ---------- dates : trois listes au lieu du calendrier (une naissance en 1985 se choisit en 3 gestes)
  var MOIS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"], P2 = function (n) { return ("0" + n).slice(-2); };
  var natif = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  function dateFacile(el) {
    var box = D.createElement("div"), S = [], msg = D.createElement("small"), an = new Date().getFullYear(); box.className = "kt-date"; msg.className = "kt-msg"; msg.hidden = true; msg.setAttribute("role", "alert"); msg.textContent = "Cette date n'existe pas.";
    var lb = D.querySelector('label[for="' + el.id + '"]'), nom = lb ? lb.textContent.replace("*", "").trim() : "Date"; box.setAttribute("role", "group"); box.setAttribute("aria-label", nom);
    [["Jour", 31], ["Mois", 12], ["Année", an - 1919]].forEach(function (d, k) {
      var s = D.createElement("select"), o = D.createElement("option"); s.setAttribute("aria-label", nom + " : " + d[0].toLowerCase()); o.value = ""; o.textContent = d[0]; s.appendChild(o);
      for (var i = 1; i <= d[1]; i++) { o = D.createElement("option"); o.value = k === 2 ? String(an + 1 - i) : P2(i); o.textContent = k === 1 ? MOIS[i - 1] : k === 2 ? o.value : i; s.appendChild(o); }
      s.addEventListener("change", function (e) { e.stopPropagation(); lire(); }); s.addEventListener("input", function (e) { e.stopPropagation(); }); S.push(s); box.appendChild(s);
    });
    function lire() {
      var j = S[0].value, m = S[1].value, a = S[2].value, v = "", plein = j && m && a;
      if (plein) { var t = new Date(+a, +m - 1, +j); if (t.getMonth() === +m - 1 && t.getDate() === +j) v = a + "-" + m + "-" + j; }
      msg.hidden = !(plein && !v); natif.set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function montrer() { var r = /^(\d{4})-(\d\d)-(\d\d)$/.exec(natif.get.call(el)); S[0].value = r ? r[3] : ""; S[1].value = r ? r[2] : ""; if (r && ![].some.call(S[2].options, function (o) { return o.value === r[1]; })) { var o = D.createElement("option"); o.value = o.textContent = r[1]; S[2].appendChild(o); } S[2].value = r ? r[1] : ""; msg.hidden = true; }
    Object.defineProperty(el, "value", { configurable: true, get: function () { return natif.get.call(el); }, set: function (v) { natif.set.call(el, v == null ? "" : v); montrer(); } });
    el.focus = function (o) { S[0].focus(o); }; el.classList.add("kt-dsrc"); el.after(box); box.after(msg);
    new MutationObserver(function () { S.forEach(function (s) { s.disabled = el.disabled; }); }).observe(el, { attributes: true, attributeFilter: ["disabled"] });
    S.forEach(function (s) { s.disabled = el.disabled; }); montrer();
  }
  [].forEach.call(D.querySelectorAll('input[type="date"]'), function (e) { if (e.id && (/^(n_|a_|an_|ar_|rp_)/.test(e.id) || e.id === "qadn" || e.id === "qlkd")) dateFacile(e); });

  // ---------- claviers adaptés
  ["n_", "a_", "an_", "ar_"].forEach(function (p) {
    (FMAP[p] || []).forEach(function (f) { var e = id(p + f[0]); if (!e || e.tagName !== "INPUT" || e.type !== "text") return; e.setAttribute("enterkeyhint", "next"); e.setAttribute("autocorrect", "off"); e.spellcheck = false;
      if (TELK.indexOf(f[0]) >= 0) { e.type = "tel"; e.setAttribute("inputmode", "numeric"); if (f[0] === "c1") e.autocomplete = "tel-national"; e.placeholder = e.placeholder || "10 chiffres"; } else if (f[0] === "email") e.setAttribute("inputmode", "email"); else e.setAttribute("autocapitalize", "characters"); });
  });

  // ---------- formulaires en étapes
  function etapes(o) {
    var p = o.p, box = id(o.box), bas = o.valider && id(o.valider), carte = id(o.carte), n = 0, FL = FMAP[p], T = D.createElement("div"), pied = D.createElement("div");
    T.className = "kt-et"; T.innerHTML = '<p><b></b><span></span></p><div><i></i></div>'; T.setAttribute("role", "status"); box.before(T);
    pied.className = "kt-pied"; pied.innerHTML = '<button type="button" class="kt-p">Précédent</button><button type="button" class="kt-s"></button>'; (o.pied ? id(o.pied) : bas).after(pied);
    var bp = pied.firstChild, bs = pied.lastChild, fins = (o.fin || []).map(id);
    var libre = function () { return !!(o.libre && o.libre()); }, dernier = function () { return o.et.length - (libre() ? 2 : 1); };
    var de = function (k) { for (var i = 0; i < o.et.length; i++) if (o.et[i].k.indexOf(k) >= 0) return i; return o.et.length - 1; };
    function cacher(e, x) { if (e) e.classList.toggle("kt-h", !!x); }
    function voir() {
      [].forEach.call(box.querySelectorAll(".fsec"), function (sec) {
        var vu = 0; [].forEach.call(sec.children, function (e) {
          if (e.tagName === "H3") { cacher(e, o.et[n].seul); return; }
          var k = e.id === p + "parmsg" ? "parr" : e.id ? e.id.slice(p.length).replace(/_w$/, "") : e.classList.contains("idnote") ? "nom" : "photo", x = de(k) !== n; cacher(e, x); if (!x) vu++;
        }); cacher(sec, !vu);
      });
      fins.forEach(function (e) { cacher(e, n !== o.et.length - 1); }); if (bas) cacher(bas, true); (o.debut || []).forEach(function (q) { cacher(D.querySelector(q), n > 0); });
      T.querySelector("b").textContent = o.et[n].t; T.querySelector("span").textContent = "Étape " + (n + 1) + " sur " + (dernier() + 1); T.querySelector("i").style.width = Math.round((n + 1) / (dernier() + 1) * 100) + "%";
      bp.hidden = n === 0; var fin = n === o.et.length - 1; bs.hidden = libre() && n === dernier(); bs.textContent = fin ? "VALIDER" : "Suivant"; bs.classList.toggle("kt-v", fin); pied.hidden = bp.hidden && bs.hidden;
    }
    function aller(i, haut) { n = Math.max(0, Math.min(i, dernier())); voir(); if (haut !== false) carte.scrollIntoView({ block: "start" }); if (o.garde) garder(); }
    function erreur(w, t) { w.classList.add("kt-ko"); var m = w.querySelector(".kt-err"); if (!m) { m = D.createElement("small"); m.className = "kt-msg kt-err"; m.setAttribute("role", "alert"); w.appendChild(m); } m.textContent = t; }
    function controler() {
      var bad = null; FL.forEach(function (f) { if (de(f[0]) !== n) return; var e = id(p + f[0]), w = id(p + f[0] + "_w"), v = e.value.trim(), t = ""; if (w.hidden || e.disabled) return;
        if ((f[5] || (o.plus || []).indexOf(f[0]) >= 0) && !v) t = f[2] === "s" || f[2] === "p" ? "Faites un choix dans la liste." : f[2] === "d" ? "Choisissez le jour, le mois et l'année." : "Ce champ est obligatoire.";
        else if (v && TELK.indexOf(f[0]) >= 0 && v.replace(/\D/g, "").length !== 10) t = "Le numéro doit avoir 10 chiffres.";
        else if (v && f[0] === "dn" && v > new Date().toISOString().slice(0, 10)) t = "Cette date est dans le futur.";
        if (!t && f[0] === "niv" && box.id !== "fan" && box.id !== "far" && id(p + "cat").value === "ADULTE" && v === "5ÈME ANNÉE") t = "Pour les adultes, le niveau s'arrête à la 4ème année.";
        if (t) { erreur(w, t); bad = bad || e; } });
      if (bad) { bad.focus({ preventScroll: true }); bad.closest(".frow").scrollIntoView({ block: "center" }); } return !bad;
    }
    function effacer(e) { var w = e.target.closest && e.target.closest(".kt-ko"); if (w) { w.classList.remove("kt-ko"); var m = w.querySelector(".kt-err"); if (m) m.remove(); } }
    box.addEventListener("input", effacer); box.addEventListener("change", effacer);
    bs.onclick = function () { if (n === o.et.length - 1) { bas.click(); return; } if (!controler()) return; history.pushState({ kt: p, n: n + 1 }, ""); aller(n + 1); };
    bp.onclick = function () { if (history.state && history.state.kt === p && history.state.n === n) history.back(); else aller(n - 1); };
    window.addEventListener("popstate", function (e) { if (!carte.offsetParent) return; aller(e.state && e.state.kt === p ? e.state.n : 0); });
    // touche « Suivant » du clavier : champ suivant, sinon étape suivante
    box.addEventListener("keydown", function (e) { if (e.key !== "Enter" || e.target.tagName !== "INPUT") return; e.preventDefault(); var L = [].filter.call(box.querySelectorAll("input:not([type=hidden]):not([type=radio]):not([readonly]),select"), function (x) { return x.offsetParent && !x.disabled; }), i = L.indexOf(e.target); if (L[i + 1]) L[i + 1].focus(); else { e.target.blur(); bs.click(); } });
    // saisie gardée si la page se recharge (appel reçu, retour en arrière) ; effacée à la fermeture de l'onglet
    var CLE = "kt_saisie_" + p, minuteur = null;
    function garder() { clearTimeout(minuteur); minuteur = setTimeout(function () { try { var v = collect(p); delete v.photo; if (v.nom || v.prenom || v.c1) sessionStorage.setItem(CLE, JSON.stringify({ v: v, n: n })); } catch (e) {} }, 300); }
    function oublier() { clearTimeout(minuteur); try { sessionStorage.removeItem(CLE); } catch (e) {} }
    if (o.garde) {
      box.addEventListener("input", garder); box.addEventListener("change", garder);
      var g = null; try { g = JSON.parse(sessionStorage.getItem(CLE) || "null"); } catch (e) {}
      if (g && g.v) { delete g.v.annee; fill(p, g.v); id(p + "annee").value = ANNEE; n = Math.min(g.n || 0, o.et.length - 1);
        var note = D.createElement("div"), r = D.createElement("button"); note.className = "kt-note"; note.append("Votre saisie a été gardée."); r.type = "button"; r.textContent = "Tout effacer"; r.onclick = function () { oublier(); fill(p, {}); note.remove(); aller(0); oublier(); }; note.appendChild(r); T.before(note); }
    }
    voir();
    return { debut: function () { oublier(); aller(0, false); oublier(); }, voir: voir };
  }
  var actif = function (x) { B.classList.toggle("kt-wiz", !!x); };
  var quand = function (el, f) { new MutationObserver(f).observe(el, { attributes: true, attributeFilter: ["hidden"] }); };
  var CAT = [{ t: "Le catéchumène", seul: 1, k: ["photo", "civ", "nom", "prenom", "dn", "lieu"] }, { t: "Contacts et catéchèse", seul: 1, k: ["c1", "c2", "hab", "cat", "niv", "annee", "prof", "jour", "sm"] },
    { t: "Les parents", k: ["pn", "pp", "po", "pprof", "prel", "pc", "mn", "mp", "mo", "mprof", "mrel", "mc"] }, { t: "Correspondant et baptême", k: ["kn", "kp", "kc", "kl", "bap", "bnum", "bdate", "blieu", "parr", "parn", "parc"] }, { t: "Paiement et validation", k: [] }];
  var ANI = [{ t: "Vous", seul: 1, k: ["photo", "civ", "nom", "prenom", "dn", "lieu", "c1", "c2", "email"] }, { t: "Votre engagement", seul: 1, k: ["cat", "niv", "annee", "deb", "prof", "jour", "exp"] }, { t: "Sacrements et situation", seul: 1, k: [] }];
  if (VUE === "pre_n") { var wn = etapes({ p: "n_", box: "fn", carte: "pn", valider: "vn", fin: ["payN", "en"], et: CAT, garde: true }); actif(!!DB.cur); quand(id("rn"), function () { if (!id("rn").hidden) wn.debut(); }); }
  if (VUE === "pre_a") { var wa = etapes({ p: "a_", box: "fa", carte: "pa", valider: "va", pied: "wa", fin: ["payA"], et: CAT, debut: ["#wa .arow"], libre: function () { return id("pa").classList.contains("dupm"); } });
    var maj = function () { var v = !id("wa").hidden; id("wa").nextElementSibling.classList.toggle("kt-h", !v); actif(v); if (v) wa.debut(); }; quand(id("wa"), maj); new MutationObserver(function () { if (!id("wa").hidden) wa.debut(); }).observe(id("pa"), { attributes: true, attributeFilter: ["class"] }); maj(); }
  if (VUE === "anim_n") { var wj = etapes({ p: "an_", box: "fan", carte: "an", valider: "van", fin: ["ean"], et: ANI, plus: ["deb"], garde: true }); actif(!!DB.cur); quand(id("fiche"), function () { if (!id("fiche").hidden) wj.debut(); }); }
  if (VUE === "anim_r") { var wr = etapes({ p: "ar_", box: "far", carte: "ar", valider: "var", fin: ["ear2"], et: ANI, plus: ["deb"] }); quand(id("war"), function () { var v = !id("war").hidden; actif(v); if (v) wr.debut(); }); }
})();
