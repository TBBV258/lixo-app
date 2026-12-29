/* Recolixo — app (JS puro, sem build). Rotas por hash, estado em localStorage. */
(function () {
  'use strict';
  const MODE = window.RECOLIXO_APP || 'ambos'; // 'cliente' | 'recolhedor' | 'ambos'

  /* ============ Estado ============ */
  const KEY = 'recolixo.v1';
  const DEFAULT_STATE = {
    nome: '', telefone: '', endereco: '', zona: null, latlng: null, origem: null,
    sub: null, faturas: [], pedidos: [], lixo: null, avaliacao: null,
    clientesExtra: [], veiculosExtra: [], rotasExtra: []
  };
  let S = load();
  function load() {
    try { return Object.assign({}, DEFAULT_STATE, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULT_STATE); }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* modo privado */ } }

  // Chegada por QR code: cliente.html?zona=polana
  (function fromQR() {
    try {
      const q = new URLSearchParams(location.search), z = q.get('zona'), b = q.get('b');
      if (z && ZONAS.some(x => x.id === z)) { S.zona = z; S.origem = 'QR'; if (b && /^[a-z0-9]{4,20}$/i.test(b)) S.brochura = b; save(); }
    } catch (e) { /* ignora */ }
  })();

  /* ============ Utilitários ============ */
  const sync = p => { if (p && p.catch) p.catch(e => console.warn('sync:', e && e.message)); };
  const $app = document.getElementById('app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' ' + CONFIG.moeda;
  const zonaById = id => ZONAS.find(z => z.id === id);
  const zonaNome = id => (zonaById(id) || {}).nome || '—';
  const empresaById = id => EMPRESAS.find(e => e.id === Number(id));
  const pctDe = e => (e && e.comissao != null ? Number(e.comissao) : CONFIG.comissao);
  const split = (valor, e) => { const comissao = Math.round(valor * pctDe(e)); return { comissao, repasse: valor - comissao }; };
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesRef = d => MESES[d.getMonth()] + ' ' + d.getFullYear();
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const icon = (n, cls) => `<span class="material-symbols-outlined ${cls || ''}" aria-hidden="true">${n}</span>`;

  function nextPickup(dias) {
    const now = new Date();
    for (let i = 0; i < 8; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const idx = d.getDay() - 1; // 0=Seg ... 5=Sáb ; domingo = -1
      if (idx >= 0 && dias.includes(DIAS[idx])) {
        return (i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : DIAS[idx]) + ' · ' + d.getDate() + ' ' + MESES[d.getMonth()];
      }
    }
    return '—';
  }

  function distKm(lat1, lng1, lat2, lng2) {
    const R = 6371, rad = x => x * Math.PI / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function zonaMaisPerto(lat, lng) {
    let best = null, bd = Infinity;
    ZONAS.forEach(z => { const d = distKm(lat, lng, z.lat, z.lng); if (d < bd) { bd = d; best = z; } });
    return bd <= 6 ? best : null; // fora de 6 km = sem cobertura
  }

  function toast(msg) {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  /* ============ Folhas (bottom sheets) ============ */
  let sheetEl = null;
  function openSheet(html, onMount) {
    closeSheet();
    sheetEl = document.createElement('div');
    sheetEl.className = 'scrim';
    sheetEl.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grabber"></div>${html}</div>`;
    sheetEl.addEventListener('click', e => { if (e.target === sheetEl) closeSheet(); });
    document.body.appendChild(sheetEl);
    const first = sheetEl.querySelector('input,select,textarea');
    if (first && !matchMedia('(pointer:coarse)').matches) first.focus();
    if (onMount) onMount(sheetEl);
  }
  function closeSheet() {
    if (sheetEl) { sheetEl.remove(); sheetEl = null; }
    if (leafletMap) { try { leafletMap.remove(); } catch (e) { /* ok */ } leafletMap = null; }
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

  /* ============ Componentes ============ */
  const badge = (txt, kind) => `<span class="badge ${kind || ''}" role="status">${esc(txt)}</span>`;

  function tabsNav(label, items, active) {
    return `<nav class="tabs-wrap" aria-label="${label}"><div class="tabs" role="tablist">${items.map(([id, txt, href]) =>
      `<button role="tab" class="tab" aria-selected="${id === active}" tabindex="${id === active ? 0 : -1}" data-go="${href}">${txt}</button>`).join('')}</div></nav>`;
  }
  function dock(primary, secondary) {
    return `<div class="dock-wrap"><div class="dock">
      <button class="btn" data-act="${primary.act}" ${primary.attrs || ''}>${icon(primary.icon)}<span>${primary.label}</span></button>
      ${secondary ? `<button class="icon-btn sm" aria-label="${secondary.label}" data-act="${secondary.act}">${icon(secondary.icon)}</button>` : ''}
    </div></div>`;
  }
  function switchBtn() {
    if (MODE === 'cliente') return Backend.ready() ? `<button class="icon-btn" aria-label="Terminar sessão" data-act="sair-cli">${icon('logout')}</button>` : '';
    if (MODE === 'recolhedor') return `<button class="icon-btn" aria-label="Terminar sessão" data-act="sair-pro">${icon('logout')}</button>`;
    return `<button class="icon-btn" aria-label="Trocar perfil" data-go="#/">${icon('swap_horiz')}</button>`;
  }

  /* ============ Arranque, login do cliente (SMS) e da empresa ============ */
  let booted = false;
  const login = { step: 'tel', tel: '', erro: '', busy: false, reenvio: 0 };
  function reenvioTxt() { const f = Math.ceil((login.reenvio - Date.now()) / 1000); return f > 0 ? 'Reenviar em ' + f + ' s' : 'Reenviar código'; }
  // Conta 60 s mexendo só no botão, para não apagar o código que a pessoa está a escrever
  let reenvioTimer = null;
  function esperarReenvio() {
    login.reenvio = Date.now() + 60000; clearInterval(reenvioTimer);
    reenvioTimer = setInterval(() => {
      const b = document.querySelector('[data-act="sms-reenviar"]'), fim = Date.now() >= login.reenvio;
      if (b) { b.textContent = reenvioTxt(); b.disabled = !fim; }
      if (fim) clearInterval(reenvioTimer);
    }, 1000);
  }
  const OUTRA = { cliente: ['recolhedor.html', 'É uma empresa de recolha? Abra a App Recolhedor'], recolhedor: ['./', 'É cliente? Abra a App Cliente'] };
  const outraApp = () => OUTRA[MODE] ? `<a class="label-sm c-primary" href="${OUTRA[MODE][0]}">${OUTRA[MODE][1]}</a>` : '';
  const brand = (sub) => `<div class="brand"><div class="avatar lg logo"><img src="marca/simbolo.png" alt=""></div><div><img class="nome" src="marca/nome.png" alt="Recolixo"><span class="label-sm muted">${sub}</span></div></div>`;
  function viewSplash() { return { cls: 'app', html: `<div class="view" style="align-items:center;justify-content:center">${brand(MODE === 'recolhedor' ? 'App Recolhedor' : 'Maputo · Moçambique')}</div>` }; }
  function viewLogin() {
    const tel = login.step === 'tel';
    return { cls: 'app', html: `<div class="view" style="padding:var(--section) var(--margin);gap:var(--section);justify-content:space-between">
      <header class="row">${brand('Maputo · Moçambique')}${S.origem === 'QR' ? badge('Via QR Code') : ''}</header>
      <main class="stack" style="gap:var(--section);margin:auto 0">
        <section class="stack-sm"><h1 class="display">${tel ? 'Entre com o seu <em>telemóvel</em>' : 'Introduza o <em>código</em>'}</h1>
          <p class="body-lg muted">${tel ? 'Enviamos um código por SMS para confirmar o seu número.' : 'Enviámos um código por SMS para +258 ' + esc(login.tel) + '.'}</p></section>
        ${tel ? `<form class="stack" data-form="sms-send"><div class="field"><label for="sm-t">Número de telemóvel</label><input class="input mono" id="sm-t" name="tel" inputmode="numeric" autocomplete="tel-national" placeholder="84 123 4567" maxlength="11" value="${esc(login.tel)}" required></div>
          <span class="err label-sm" style="color:var(--error)" ${login.erro ? '' : 'hidden'}>${esc(login.erro)}</span><button class="btn" type="submit" ${login.busy ? 'disabled' : ''}>${login.busy ? 'A enviar…' : 'Enviar código'}</button></form>`
        : `<form class="stack" data-form="sms-verify"><div class="field"><label for="sm-c">Código de 6 dígitos</label><input class="input mono" id="sm-c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······" required></div>
          <span class="err label-sm" style="color:var(--error)" ${login.erro ? '' : 'hidden'}>${esc(login.erro)}</span><button class="btn" type="submit" ${login.busy ? 'disabled' : ''}>${login.busy ? 'A confirmar…' : 'Confirmar'}</button>
          <button class="btn ghost" type="button" data-act="sms-reenviar" ${login.reenvio > Date.now() ? 'disabled' : ''}>${reenvioTxt()}</button>
          <button class="btn ghost" type="button" data-act="sms-voltar">Mudar o número</button></form>`}
        ${CONFIG.smsObrigatorio ? '' : `<button class="btn ghost" data-act="sms-skip">Continuar sem código (modo de demonstração)</button>`}
      </main><footer class="row divider">${outraApp()}</footer></div>` };
  }
  function viewProLogin() {
    return { cls: 'app', html: `<div class="view" style="padding:var(--section) var(--margin);gap:var(--section);justify-content:space-between">
      <header class="row">${brand('App Recolhedor')}</header>
      <main class="stack" style="gap:var(--section);margin:auto 0">
        <section class="stack-sm"><h1 class="display">Entre na conta da <em>empresa</em></h1><p class="body-lg muted">Para administradores e motoristas de empresas de recolha aprovadas pelo Recolixo.</p></section>
        <form class="stack" data-form="pro-login"><div class="field"><label for="pl-e">Email</label><input class="input" id="pl-e" name="email" type="email" required autocomplete="username"></div>
        <div class="field"><label for="pl-p">Palavra-passe</label><input class="input" id="pl-p" name="password" type="password" required autocomplete="current-password"></div>
        <span class="err label-sm" id="pl-err" style="color:var(--error)" hidden></span><button class="btn" type="submit">Entrar</button></form>
        <button class="btn ghost" data-act="pro-demo">Ver demonstração</button>
      </main><footer class="row divider">${outraApp()}</footer></div>` };
  }

  /* ============ Vistas: entrada ============ */
  function viewEntrada() {
    return {
      cls: 'app', html: `<div class="view" style="padding:var(--section) var(--margin);gap:var(--section);justify-content:space-between">
      <header class="row">
        <div class="brand"><div class="avatar lg logo"><img src="marca/simbolo.png" alt=""></div>
          <div><img class="nome" src="marca/nome.png" alt="Recolixo"><span class="label-sm muted">${CONFIG.cidade} · Moçambique</span></div></div>
        ${S.origem === 'QR' ? badge('Via QR Code') : ''}
      </header>
      <main class="stack" style="gap:var(--section);margin:auto 0">
        <section class="stack-sm">
          <h1 class="display">Recolha de lixo simples na sua zona</h1>
          <p class="body-lg muted" style="max-width:60ch">Marque a sua localização em ${CONFIG.cidade}, compare empresas com preços em ${CONFIG.moeda} e pague directamente no app.</p>
        </section>
        <section class="stack" aria-label="Seleção de perfil">
          <a class="card link" href="#/provedor/dashboard">
            <div class="row gap-md" style="gap:var(--g-lg)"><div class="tile">${icon('local_shipping')}</div>
              <div class="stack-xs"><h2 class="title">Empresa de Recolha</h2><p class="body muted">${esc(empresaById(CONFIG.providerId).nome)} · Repasses em ${CONFIG.moeda}</p></div></div>
            ${icon('arrow_forward', 'c-primary')}
          </a>
          <a class="card link green" href="#/cliente/${S.sub ? 'inicio' : 'empresas'}">
            <div class="row gap-md" style="gap:var(--g-lg)"><div class="tile green">${icon('person')}</div>
              <div class="stack-xs"><h2 class="title">Condomínio ou Cliente</h2><p class="body muted">Marcar localização · Ver preços</p></div></div>
            ${icon('arrow_forward', 'c-secondary')}
          </a>
        </section>
      </main>
      <footer class="row divider"><span class="label-sm muted">Condomínios, empresas e bairros</span><span class="mono muted">${CONFIG.cidade}</span></footer>
    </div>` };
  }

  /* ============ Cliente ============ */
  const CLI_TABS = [['inicio', 'Início', '#/cliente/inicio'], ['empresas', 'Empresas', '#/cliente/empresas'], ['faturas', 'Faturas', '#/cliente/faturas'], ['perfil', 'Perfil', '#/cliente/perfil']];

  function clienteShell(active, main, dockHtml) {
    const sub = S.zona ? `${zonaNome(S.zona)} · ${CONFIG.cidade}` : 'Localização por marcar';
    return `<div class="view">
      <header class="topbar"><div class="brand"><div class="avatar logo"><img src="marca/simbolo.png" alt=""></div>
        <div><span class="title">${esc(S.nome || 'Cliente Recolixo')}</span><span class="label-sm muted">${esc(sub)}</span></div></div>${switchBtn()}</header>
      ${tabsNav('Navegação do Cliente', CLI_TABS, active)}
      <main class="main">${main}</main>${dockHtml || ''}</div>`;
  }

  function pendente() { return S.faturas.find(f => f.estado === 'pendente'); }

  function faturaCard(f) {
    const e = empresaById(f.empresaId);
    return `<article class="card"><header class="row">
        <h3 class="title">Plano mensal · ${esc(e ? e.nome : '')}</h3>${f.estado === 'paga' ? badge('Paga') : badge('Pendente', 'error')}</header>
      <div class="row"><p class="body muted tnum">${esc(f.ref)}${f.estado === 'paga' ? ' · ' + esc(f.metodo || '') : ' · vence ' + esc(f.vence || '')}</p>
        <span class="h-md tnum">${money(f.valor)}</span></div>
      ${f.estado === 'pendente' ? `<button class="btn" data-go="#/cliente/pagar/fatura/${f.id}">Pagar ${money(f.valor)} no App</button>` : ''}</article>`;
  }

  const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  function fmtQuando(iso) {
    const d = new Date(iso); if (isNaN(d)) return '—';
    return DIAS_CURTOS[d.getDay()] + ' · ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  // Lê DateTimeOriginal (ou DateTime) dos metadados EXIF do ficheiro original; devolve Date ou null
  function lerDataFoto(buf) {
    try {
      const v = new DataView(buf), txt = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n));
      if (v.getUint16(0) !== 0xFFD8) return null;
      let off = 2;
      while (off + 4 < v.byteLength && v.getUint8(off) === 0xFF) {
        const marker = v.getUint8(off + 1), len = v.getUint16(off + 2);
        if (marker === 0xE1 && txt(off + 4, 6) === 'Exif\0\0') return parseTiffData(v, off + 10);
        if (marker === 0xDA) break;
        off += 2 + len;
      }
    } catch (e) { /* ficheiro sem EXIF legível */ }
    return null;
  }
  function parseTiffData(v, t) {
    const bo = v.getUint16(t); const le = bo === 0x4949; if (bo !== 0x4949 && bo !== 0x4D4D) return null;
    const ifd = (p) => { const map = {}, n = v.getUint16(p, le); for (let i = 0; i < n; i++) { const e = p + 2 + i * 12; map[v.getUint16(e, le)] = e; } return map; };
    const str = (e) => {
      const count = v.getUint32(e + 4, le), o = count > 4 ? t + v.getUint32(e + 8, le) : e + 8;
      return String.fromCharCode(...new Uint8Array(v.buffer, o, count - 1));
    };
    const ifd0 = ifd(t + v.getUint32(t + 4, le));
    let tags = ifd0;
    if (ifd0[0x8769]) tags = Object.assign({}, ifd0, ifd(t + v.getUint32(ifd0[0x8769] + 8, le)));
    const raw = tags[0x9003] || tags[0x0132];
    const m = raw && str(raw).match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
    if (!m) return null;
    // Câmaras guardam hora local; assume-se Moçambique (UTC+2)
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+02:00`);
    return isNaN(d) ? null : d;
  }
  function comprimirFoto(file) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); c.toBlob(b => b ? resolve(b) : reject(new Error('foto')), 'image/jpeg', 0.7);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('foto')); };
      img.src = url;
    });
  }
  const MOTIVOS = { camiao_nao_passou: 'Camião não passou', incompleta: 'Recolha incompleta', atraso: 'Atraso superior a 4 horas' };
  // Sem confirmação automática: a recolha só fica validada por foto de hoje (metadados) ou pelo cliente
  function recolhaConfirmada(r) { return !!(r.conf || r.val); }
  function recolhaEstado(r) {
    if (recolhaConfirmada(r)) return '';
    return `<p class="label-sm muted">Aguarda validação: o motorista envia a foto de hoje ou pode confirmar já.</p><div class="row" style="gap:var(--g-sm);justify-content:flex-start"><button class="btn sm" data-act="conf-recolha">Confirmar</button><button class="btn sm ghost" data-act="falha">Reportar falha</button></div>`;
  }
  function ocorrenciaCard() {
    const o = S.ocorrencia; if (!o) return '';
    const est = { retido: ['Em análise', 'warn'], regularizado: ['Regularizada pela empresa', 'warn'], registado: ['Registada', 'neutral'], libertado: ['Resolvida', ''], reembolsado: ['Reembolsada', ''] }[o.estado] || ['Registada', 'neutral'];
    return `<section class="stack"><h2 class="title">Falha reportada</h2><article class="card rowcard"><div class="stack-xs"><h3 class="title">${esc(MOTIVOS[o.motivo] || 'Falha')}</h3><p class="body muted">${o.estado === 'retido' ? 'A empresa foi avisada e tem ' + CONFIG.prazoReagendarH + ' horas para reagendar a recolha. O repasse está retido.' : o.estado === 'regularizado' ? 'A empresa já recolheu. O Recolixo está a confirmar antes de libertar o repasse.' : 'Obrigado pelo aviso.'}</p></div>${badge(est[0], est[1])}</article></section>`;
  }

  function viewClienteInicio() {
    let main;
    const e = S.sub && empresaById(S.sub.empresaId);
    if (!e) {
      main = `<section class="card pad-xl empty" style="border-radius:var(--r-lg)">
        <div class="tile">${icon('pin_drop')}</div>
        <h1 class="h-md">Ainda sem empresa de recolha</h1>
        <p class="body muted">Marque o seu ponto de recolha para ver as empresas da sua zona, com preços e dias.</p>
        <button class="btn" data-go="#/cliente/empresas">Ver empresas na minha zona</button></section>`;
    } else {
      const p = pendente();
      main = `<section class="card pad-xl" aria-label="Estado do serviço">
        <div class="row"><h1 class="h-md">${esc(e.nome)}</h1>${badge('Ativo')}</div>
        <div class="grid2 divider"><div class="stack-xs"><span class="label-sm muted">Dias de recolha</span><span class="body">${e.dias.join(' · ')}</span></div>
          <div class="stack-xs"><span class="label-sm muted">Mensalidade</span><span class="mono" style="font-size:13px">${money(e.preco)} / mês</span></div></div></section>
        ${p ? `<section class="stack"><h2 class="title">Pagamento ao Recolixo</h2>${faturaCard(p)}</section>` : ''}
        ${ocorrenciaCard()}
        ${S.ultimaRecolha ? `<section class="stack"><h2 class="title">Última recolha</h2>
          <article class="card rowcard"><div class="stack-xs"><h3 class="title tnum">${esc(fmtQuando(S.ultimaRecolha.em))}</h3><p class="body muted">Recolhida por ${esc(e.nome)}</p>${recolhaEstado(S.ultimaRecolha)}</div>${badge(recolhaConfirmada(S.ultimaRecolha) ? 'Confirmada' : 'Realizada')}</article></section>` : ''}
        <section class="stack"><h2 class="title">Próxima recolha</h2>
          <article class="card rowcard"><div class="stack-xs"><h3 class="title tnum">${esc(nextPickup(e.dias))}</h3><p class="body muted">${esc(e.periodo)} · ${esc(e.nome)}</p></div>${badge('Agendada', 'neutral')}</article></section>
        ${Backend.session && S.codigo ? `<section class="card rowcard"><div class="stack-xs"><span class="label-sm muted">O seu código de recolha</span><span class="mono" style="font-size:20px;letter-spacing:.12em">${esc(S.codigo)}</span><span class="label-sm muted">Mostre ao motorista para confirmar a recolha.</span></div></section>` : ''}
        ${lixoCard()}
        <section class="grid2"><button class="btn ghost" data-act="falha">${icon('report')} Reportar falha</button><button class="btn ghost" data-act="alertas">${icon('notifications_active')} Alertas</button></section>
        ${S.pedidos.length ? `<section class="stack"><h2 class="title">Pedidos de recolha extra</h2>${S.pedidos.slice(-3).reverse().map(p2 =>
          `<article class="card rowcard"><div class="stack-xs"><h3 class="title">${esc(p2.data)}</h3><p class="body muted">${esc(p2.nota || 'Recolha extra')}</p></div>${badge('Pedido enviado', 'warn')}</article>`).join('')}</section>` : ''}`;
    }
    return { cls: 'app', html: clienteShell('inicio', main, dock({ act: 'pedido', icon: 'local_shipping', label: 'Solicitar Recolha' }, { act: 'avaliar', icon: 'star', label: 'Avaliar serviço' })) };
  }

  function lixoCard() {
    if (S.lixo) return `<section class="card rowcard"><div class="stack-xs"><h2 class="title">Lixo marcado para recolha</h2><p class="body muted">Marcado ${esc(fmtQuando(S.lixo.em))}. O motorista já vê o seu ponto no mapa.</p></div><button class="btn text" data-act="lixo-cancelar">Cancelar</button></section>`;
    return `<section class="card stack-sm"><h2 class="title">Tem lixo para carregar?</h2><p class="body muted">${S.latlng ? 'Marque e a empresa inclui o seu ponto na rota.' : 'Primeiro marque no mapa onde está o lixo.'}</p><button class="btn" data-act="${S.latlng ? 'lixo-marcar' : 'mapa'}">${icon(S.latlng ? 'delete' : 'pin_drop')} ${S.latlng ? 'Tenho lixo para recolher' : 'Marcar localização'}</button></section>`;
  }

  let sortBy = 'preco';
  function viewClienteEmpresas() {
    const z = S.zona;
    const locCard = `<section class="card flush ${z ? 'cheio' : ''}" aria-label="Localização marcada">
      <div class="card-head row" style="justify-content:flex-start;gap:var(--g-md)">
        <div class="avatar lg" style="border-radius:50%">${icon('location_on')}</div>
        <div class="stack-xs grow"><span class="label-sm c-primary">${z ? 'Ponto de recolha marcado' : 'Sem localização'}</span>
          <h1 class="title">${esc(S.endereco || (z ? zonaNome(z) : 'Marque onde quer a recolha'))}</h1></div></div>
      <div class="card-foot row"><span class="body muted">${z ? 'Zona: ' + esc(zonaNome(z)) + ', ' + CONFIG.cidade : 'Mapa, GPS ou escolha a zona'}</span>
        <button class="btn text" data-act="mapa">${z ? 'Alterar' : 'Marcar'}</button></div></section>`;

    let lista = '';
    if (z) {
      const arr = EMPRESAS.filter(e => e.zonas.includes(z)).sort((a, b) => sortBy === 'preco' ? a.preco - b.preco : b.avaliacao - a.avaliacao);
      lista = `<section class="stack" aria-label="Empresas disponíveis na zona">
        <div class="row"><h2 class="h-md">Empresas na sua zona</h2><span class="label-sm muted tnum">${arr.length} ${arr.length === 1 ? 'opção' : 'opções'}</span></div>
        <div class="stack">${arr.map((e, i) => {
          const atual = S.sub && S.sub.empresaId === e.id;
          return `<article class="card ${i === 0 ? 'sel' : ''}">
            <header class="row start"><div class="stack-xs"><h3 class="title">${esc(e.nome)}</h3>
              <p class="body muted">${e.dias.length === 6 ? 'Diária (Seg–Sáb)' : e.dias.join(' · ')} · ${esc(e.periodo)}</p></div>
              ${badge(e.avaliacao.toFixed(1) + ' ★', i === 0 ? '' : 'neutral')}</header>
            <div class="row divider" style="align-items:baseline"><span class="label-sm muted">Mensalidade</span><span class="h-md tnum">${money(e.preco)}</span></div>
            ${atual ? `<button class="btn ghost" disabled>Empresa atual</button>`
              : `<button class="btn ${i === 0 ? '' : 'ghost'}" data-go="#/cliente/pagar/empresa/${e.id}">${i === 0 ? 'Selecionar e Pagar' : 'Selecionar'}</button>`}</article>`;
        }).join('') || `<div class="card empty"><p class="body muted">Ainda não há empresas a servir esta zona.</p></div>`}</div></section>`;
      if (!arr.length) lista = lista.replace('0 opções', 'sem opções');
    }
    return { cls: 'app', html: clienteShell('empresas', locCard + lista, dock({ act: 'mapa', icon: 'pin_drop', label: 'Marcar no Mapa' }, { act: 'ordenar', icon: 'tune', label: 'Ordenar empresas' })) };
  }

  function viewClienteFaturas() {
    const fs = S.faturas.slice().sort((a, b) => (a.estado === 'pendente' ? -1 : 1) - (b.estado === 'pendente' ? -1 : 1) || b.criada - a.criada);
    const main = fs.length ? `<section class="stack"><h1 class="h-md">Faturas</h1>${fs.map(faturaCard).join('')}</section>`
      : `<section class="card empty"><div class="tile">${icon('receipt_long')}</div><h1 class="h-md">Sem faturas ainda</h1><p class="body muted">Quando escolher uma empresa e pagar, as faturas aparecem aqui.</p><button class="btn" data-go="#/cliente/empresas">Escolher empresa</button></section>`;
    return { cls: 'app', html: clienteShell('faturas', main, '') };
  }

  function viewClientePerfil() {
    const main = `<form class="stack" data-form="perfil" autocomplete="on"><h1 class="h-md">O seu perfil</h1>
      <div class="field"><label for="p-nome">Nome do condomínio / empresa / cliente</label><input class="input" id="p-nome" name="nome" value="${esc(S.nome)}" placeholder="Ex.: Condomínio Polana"></div>
      <div class="field"><label for="p-tel">Telemóvel</label><input class="input" id="p-tel" name="telefone" inputmode="tel" value="${esc(S.telefone)}" placeholder="84 123 4567"></div>
      <div class="field"><label for="p-end">Morada do ponto de recolha</label><input class="input" id="p-end" name="endereco" value="${esc(S.endereco)}" placeholder="Av. Julius Nyerere, 420"></div>
      <div class="row"><span class="body muted">Zona</span><span class="label-lg">${S.zona ? esc(zonaNome(S.zona)) : '—'}</span></div>
      ${S.origem === 'QR' ? `<div class="row"><span class="body muted">Origem</span>${badge('Via QR Code')}</div>` : ''}
      <button class="btn" type="submit">Guardar</button>
      <button class="btn ghost" type="button" data-act="mapa">${icon('pin_drop')} Marcar localização</button></form>
      <div class="note">${icon('info')}<p class="label-sm">Modo demonstração: dados guardados apenas neste dispositivo e nenhum pagamento é realmente cobrado.</p></div>
      <button class="btn ghost" data-act="reset">${icon('restart_alt')} Repor dados de demonstração</button>`;
    return { cls: 'app', html: clienteShell('perfil', main, '') };
  }

  /* ---------- Checkout ---------- */
  let pay = { metodo: 'mpesa', tel: '', busy: false };
  function viewPagar(modo, id) {
    let empresa, valor, fatura = null;
    if (modo === 'fatura') {
      fatura = S.faturas.find(f => String(f.id) === String(id));
      if (!fatura) return viewClienteFaturas();
      empresa = empresaById(fatura.empresaId); valor = fatura.valor;
    } else {
      empresa = empresaById(id);
      if (!empresa) return viewClienteEmpresas();
      valor = empresa.preco;
    }
    const { comissao, repasse } = split(valor, empresa);
    const back = modo === 'fatura' ? '#/cliente/inicio' : '#/cliente/empresas';
    const M = (k, nome, sub, ic, off) => `<button type="button" class="method" data-act="metodo" data-v="${k}" aria-pressed="${pay.metodo === k}" ${off ? 'disabled style="opacity:.55;cursor:not-allowed"' : ''}>
      <div class="row gap-md"><div class="tile sm">${icon(ic)}</div><div class="stack-xs" style="text-align:left"><span class="title">${nome}</span><span class="body muted">${sub}</span></div></div>
      ${off ? badge('Em breve', 'neutral') : icon(pay.metodo === k ? 'check_circle' : 'radio_button_unchecked', 'check fill')}</button>`;
    return { cls: 'app flow', html: `<div class="view" style="padding:var(--g-lg) var(--margin);gap:var(--section);justify-content:space-between">
      <header class="row gap-md"><button class="icon-btn" aria-label="Voltar" data-go="${back}">${icon('arrow_back')}</button>
        <div class="stack-xs"><h1 class="h-md">Pagamento ao Recolixo</h1><span class="label-sm muted">${esc(S.zona ? zonaNome(S.zona) + ' · ' + CONFIG.cidade : CONFIG.cidade)}</span></div></header>
      <main class="stack" style="gap:var(--section);flex:1">
        <section class="card pad-xl" aria-label="Resumo do serviço">
          <div class="row"><div class="stack-xs"><span class="label-sm muted">Empresa selecionada</span><h2 class="title">${esc(empresa.nome)}</h2></div>${badge(empresa.dias.length === 6 ? 'Seg–Sáb' : empresa.dias.join(' · '))}</div>
          <div class="stack-sm divider">
            <div class="row"><span class="body muted">Repasse para ${esc(empresa.nome)}</span><span class="mono tnum">${money(repasse)}</span></div>
            <div class="row"><span class="body muted">Comissão Recolixo (${Math.round(pctDe(empresa) * 1000) / 10}%)</span><span class="mono tnum">${money(comissao)}</span></div>
            <div class="row divider"><span class="title">Total a pagar no app</span><span class="h-lg c-primary tnum">${money(valor)}</span></div></div></section>
        <section class="stack" aria-label="Método de pagamento"><h2 class="title">Como prefere pagar?</h2>
          <div class="stack-sm">${M('mpesa', 'M-Pesa', 'Vodacom · Confirmação imediata', 'smartphone')}${M('emola', 'e-Mola', 'Movitel · Carteira móvel', 'account_balance_wallet')}${M('cartao', 'Cartão Bancário', 'Débito ou crédito', 'credit_card', true)}</div>
          <div class="field"><label for="pay-tel">Número ${pay.metodo === 'mpesa' ? 'M-Pesa (84 ou 85)' : 'e-Mola (86 ou 87)'}</label>
            <input class="input" id="pay-tel" inputmode="numeric" maxlength="9" placeholder="8X XXX XXXX" value="${esc(pay.tel)}" autocomplete="tel-national"><span class="err" id="pay-err" hidden></span></div></section>
        <div class="note">${icon('info')}<p class="label-sm">Modo demonstração: nenhum valor é cobrado. A integração M-Pesa / e-Mola é ligada ao backend de pagamentos.</p></div>
      </main>
      <footer class="stack-sm sticky-foot">
        <button class="btn lg tnum" data-act="pagar" data-modo="${modo}" data-id="${esc(modo === 'fatura' ? fatura.id : empresa.id)}" ${pay.busy ? 'disabled' : ''}>${pay.busy ? icon('progress_activity', 'spin') + ' A processar…' : 'Pagar ' + money(valor)}</button>
        <p class="label-sm muted" style="text-align:center">O Recolixo garante a recolha e transfere o valor à empresa parceira.</p></footer></div>` };
  }

  function successSheet(metodo, valor, repasse, comissao, empresa) {
    openSheet(`<div class="empty"><div class="tile green" style="width:56px;height:56px">${icon('check_circle', 'fill')}</div>
      <h2 class="h-md">Pagamento confirmado</h2>
      <p class="body muted">${money(valor)} pagos via ${esc(metodo)} a ${esc(empresa)}. Repasse: ${money(repasse)} · Comissão Recolixo: ${money(comissao)}.</p>
      ${Backend.session ? '' : '<p class="label-sm muted">(demonstração — sem cobrança real)</p>'}</div>
      <button class="btn" data-act="close">Ver o meu serviço</button>`);
  }

  function doPay(modo, id) {
    const re = pay.metodo === 'mpesa' ? /^8[45]\d{7}$/ : /^8[67]\d{7}$/;
    const tel = pay.tel.replace(/\s/g, '');
    const err = document.getElementById('pay-err');
    if (!re.test(tel)) {
      err.hidden = false; err.textContent = pay.metodo === 'mpesa' ? 'Indique um número M-Pesa válido (84/85 + 7 dígitos).' : 'Indique um número e-Mola válido (86/87 + 7 dígitos).';
      document.getElementById('pay-tel').focus(); return;
    }
    pay.busy = true; render();
    if (Backend.session) { // pagamento via servidor (comissão calculada no Supabase)
      const nomeMetodo = pay.metodo === 'mpesa' ? 'M-Pesa' : 'e-Mola', metodo = pay.metodo;
      Backend.pay(modo, id, metodo, tel).then(r => Backend.hydrate().then(() => r)).then(r => {
        const f = S.faturas.find(x => String(x.id) === String(r.fatura_id)), e2 = empresaById(f ? f.empresaId : (S.sub && S.sub.empresaId));
        pay.busy = false; pay.tel = ''; keepSheet = true; location.hash = '#/cliente/inicio';
        successSheet(nomeMetodo, r.valor, r.repasse, r.comissao, e2 ? e2.nome : '');
      }).catch(err => { pay.busy = false; render(); toast('Pagamento não concluído: ' + (err.message || 'erro')); });
      return;
    }
    setTimeout(() => { // simulação do gateway
      const now = new Date(), nome = pay.metodo === 'mpesa' ? 'M-Pesa' : 'e-Mola';
      let f;
      if (modo === 'fatura') {
        f = S.faturas.find(x => String(x.id) === String(id));
        f.estado = 'paga'; f.metodo = nome; f.data = now.toISOString();
      } else {
        const e = empresaById(id), s = split(e.preco, e);
        S.sub = { empresaId: e.id, desde: now.toISOString() };
        S.faturas = S.faturas.filter(x => x.estado !== 'pendente');
        f = { id: uid('f'), empresaId: e.id, ref: mesRef(now), valor: e.preco, comissao: s.comissao, repasse: s.repasse, estado: 'paga', metodo: nome, data: now.toISOString(), criada: Date.now() };
        S.faturas.push(f);
      }
      const e2 = empresaById(f.empresaId), prox = new Date(now.getFullYear(), now.getMonth() + 1, 5), sp = split(e2.preco, e2);
      if (!S.faturas.some(x => x.estado === 'pendente')) {
        S.faturas.push({ id: uid('f'), empresaId: e2.id, ref: mesRef(prox), valor: e2.preco, comissao: sp.comissao, repasse: sp.repasse, estado: 'pendente', vence: '05 ' + MESES[prox.getMonth()], criada: Date.now() + 1 });
      }
      S.telefone = S.telefone || tel; save();
      pay.busy = false; pay.tel = '';
      keepSheet = true; location.hash = '#/cliente/inicio';
      successSheet(nome, f.valor, f.repasse, f.comissao, e2.name || e2.nome);
    }, 1400);
  }

  /* ---------- Mapa / localização ---------- */
  let leafletMap = null, leafletPromise = null;
  function loadLeaflet() {
    if (window.L) return Promise.resolve(true);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise(res => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s);
      setTimeout(() => res(!!window.L), 6000);
    });
    return leafletPromise;
  }

  function openMapSheet() {
    let sel = { zona: S.zona, latlng: S.latlng };
    const html = () => `<div class="row"><h2 class="h-md">Marcar ponto de recolha</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
      <div id="map" class="map map-fallback"><span class="body">A carregar mapa…</span></div>
      <button class="btn ghost" type="button" id="gps">${icon('my_location')} Usar a minha localização</button>
      <div class="field"><span class="label-sm" style="color:var(--on-surface-variant)">Ou escolha a zona</span>
        <div class="chips" id="zchips">${ZONAS.map(z => `<button type="button" class="chip" data-z="${z.id}" aria-pressed="${sel.zona === z.id}">${esc(z.nome)}</button>`).join('')}</div></div>
      <div class="field"><label for="m-end">Morada / referência</label><input class="input" id="m-end" value="${esc(S.endereco)}" placeholder="Av. Julius Nyerere, 420"></div>
      <p class="label-sm" id="m-info" style="color:var(--on-surface-variant)"></p>
      <button class="btn" id="m-ok">Confirmar localização</button>`;
    openSheet(html(), root => {
      const info = root.querySelector('#m-info'), chips = root.querySelector('#zchips');
      let marker = null;
      const setZona = (id, ll, move) => {
        sel.zona = id; if (ll) sel.latlng = ll;
        chips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.z === id)));
        info.textContent = id ? 'Zona: ' + zonaNome(id) : 'Este ponto está fora das zonas cobertas por agora.';
        if (marker && sel.latlng) marker.setLatLng(sel.latlng);
        if (move && leafletMap && sel.latlng) leafletMap.setView(sel.latlng, 14);
      };
      chips.addEventListener('click', e => {
        const c = e.target.closest('.chip'); if (!c) return;
        const z = zonaById(c.dataset.z); setZona(z.id, [z.lat, z.lng], true);
      });
      root.querySelector('#gps').addEventListener('click', async ev => {
        const btn = ev.currentTarget, lbl = btn.innerHTML;
        const fim = ll => { btn.disabled = false; btn.innerHTML = lbl; if (!ll) return; const z = zonaMaisPerto(ll[0], ll[1]); setZona(z ? z.id : null, ll, true); if (!z) toast('Fora da área coberta; escolha a zona mais próxima'); };
        const erro = m => { btn.disabled = false; btn.innerHTML = lbl; toast(m); };
        btn.disabled = true; btn.textContent = 'A obter localização…';
        const cap = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.Geolocation;
        try {
          if (cap) { // app instalada: pede a permissão do Android
            const perm = await cap.requestPermissions();
            if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') { erro('Permissão de localização recusada. Ative-a nas definições da app ou escolha a zona.'); return; }
            const p = await cap.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000 });
            fim([p.coords.latitude, p.coords.longitude]); return;
          }
        } catch (x) { erro('Não foi possível obter a localização. Ligue o GPS ou escolha a zona.'); return; }
        if (!navigator.geolocation) { erro('GPS indisponível neste dispositivo. Escolha a zona.'); return; }
        navigator.geolocation.getCurrentPosition(p => fim([p.coords.latitude, p.coords.longitude]),
          e2 => erro(e2 && e2.code === 1 ? 'Permissão de localização recusada. Autorize no navegador ou escolha a zona.' : 'Não foi possível obter a localização. Escolha a zona.'),
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 });
      });
      root.querySelector('#m-ok').addEventListener('click', () => {
        if (!sel.zona) { toast('Escolha uma zona ou toque no mapa'); return; }
        S.zona = sel.zona; S.latlng = sel.latlng; S.endereco = root.querySelector('#m-end').value.trim(); save();
        closeSheet(); render(); sync(Backend.saveProfile());
        toast('Localização guardada · ' + zonaNome(S.zona));
      });
      if (sel.zona) info.textContent = 'Zona: ' + zonaNome(sel.zona);
      loadLeaflet().then(ok => {
        const box = root.querySelector('#map'); if (!box || !sheetEl) return;
        if (!ok) { box.innerHTML = '<span class="body">Sem ligação ao mapa. Escolha a zona abaixo.</span>'; return; }
        box.className = 'map'; box.innerHTML = '';
        const z0 = zonaById(sel.zona) || ZONAS[0], c0 = sel.latlng || [z0.lat, z0.lng];
        leafletMap = L.map(box, { zoomControl: true }).setView(c0, 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(leafletMap);
        marker = L.marker(c0, { draggable: true }).addTo(leafletMap);
        const pick = ll => { const z = zonaMaisPerto(ll.lat, ll.lng); setZona(z ? z.id : null, [ll.lat, ll.lng], false); };
        leafletMap.on('click', e => { marker.setLatLng(e.latlng); pick(e.latlng); });
        marker.on('dragend', () => pick(marker.getLatLng()));
        setTimeout(() => leafletMap && leafletMap.invalidateSize(), 60);
      });
    });
  }

  async function posicaoAtual() {
    const cap = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.Geolocation;
    if (cap) {
      const perm = await cap.requestPermissions();
      if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') throw new Error('recusada');
      const p = await cap.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000 });
      return [p.coords.latitude, p.coords.longitude];
    }
    return new Promise((ok, no) => {
      if (!navigator.geolocation) return no(new Error('indisponível'));
      navigator.geolocation.getCurrentPosition(p => ok([p.coords.latitude, p.coords.longitude]), no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }

  /* ============ Empresa de recolha (provedor) ============ */
  const PRO_TABS = [['dashboard', 'Dashboard', '#/provedor/dashboard'], ['clientes', 'Clientes', '#/provedor/clientes'], ['rotas', 'Rotas', '#/provedor/rotas'], ['veiculos', 'Veículos', '#/provedor/veiculos']];

  function proEmpresa() { return (Backend.pro && Backend.pro.empresa) || empresaById(CONFIG.providerId); }

  function proClientes() {
    if (Backend.pro) return Backend.pro.clientes;
    const base = CLIENTES_DEMO.map(c => Object.assign({}, c));
    const mine = [];
    if (S.sub && S.sub.empresaId === CONFIG.providerId) {
      const paga = S.faturas.some(f => f.empresaId === CONFIG.providerId && f.estado === 'paga');
      mine.push({ id: 'me', nome: S.nome || 'Novo cliente (app)', endereco: S.endereco || 'Via app Recolixo', zona: S.zona || 'polana', dias: empresaById(CONFIG.providerId).dias, valor: empresaById(CONFIG.providerId).preco, pago: paga });
    }
    const extra = S.clientesExtra.map(c => Object.assign({}, c));
    return mine.concat(base, extra);
  }
  function proFinance() {
    if (Backend.pro) return Backend.pro.fin;
    const cs = proClientes().filter(c => c.pago);
    const bruto = cs.reduce((a, c) => a + c.valor, 0);
    const com = cs.reduce((a, c) => a + split(c.valor, proEmpresa()).comissao, 0);
    return { bruto, comissao: com, repasse: bruto - com, pagos: cs.length };
  }

  const motorista = () => !!(Backend.pro && Backend.pro.papel === 'motorista');
  // Alertas dentro da app (não são notificações com a app fechada)
  function alertasPro() {
    const cs = (Backend.pro && Backend.pro.clientes) || [];
    const atrasados = cs.filter(c => c.atrasado);
    if (!atrasados.length) return '';
    return `<section class="card alerta" role="alert"><h2 class="title">Lixo por recolher</h2>
      <p class="body">${atrasados.length} ${atrasados.length === 1 ? 'cliente tem' : 'clientes têm'} lixo marcado há mais de 24 horas sem recolha validada: ${atrasados.map(c => esc(c.nome)).join(', ')}.</p></section>`;
  }
  function provasPro() {
    const ps = (Backend.pro && Backend.pro.provas) || [];
    if (!Backend.pro || !ps.length) return '';
    const rows = ps.map(p => {
      const diasRest = Math.max(0, Math.ceil(60 - (Date.now() - new Date(p.em).getTime()) / 864e5));
      const quem = p.validada === 'foto' ? 'Validada por foto' : p.validada === 'cliente' ? 'Validada pelo cliente' : 'Aguarda validação';
      return `<article class="card rowcard"><div class="stack-xs"><h3 class="title">${esc(fmtQuando(p.em))}</h3><p class="label-sm muted">${quem} · Apaga em ${diasRest} ${diasRest === 1 ? 'dia' : 'dias'}</p></div>
        <button class="btn text" data-act="ver-prova" data-foto="${esc(p.foto)}">Ver foto</button></article>`;
    }).join('');
    return `<section class="stack"><h2 class="title">Provas de recolha</h2><p class="label-sm muted">As fotos apagam-se automaticamente ao fim de 60 dias.</p>${rows}</section>`;
  }
  function proShell(active, main, dockHtml) {
    const e = proEmpresa();
    return `<div class="view"><header class="topbar"><div class="brand"><div class="avatar logo"><img src="marca/simbolo.png" alt=""></div>
      <div><span class="title">${esc(e.nome)}</span><span class="label-sm muted">Empresa de recolha</span></div></div>${Backend.pro ? `<button class="icon-btn" aria-label="Terminar sessão" data-act="sair-pro">${icon('logout')}</button>` : switchBtn()}</header>
      ${tabsNav('Navegação do Provedor', motorista() ? PRO_TABS.filter(t => t[0] === 'rotas') : PRO_TABS, active)}<main class="main">${alertasPro()}${main}</main>${dockHtml || ''}</div>`;
  }
  const pStatus = c => c.pago ? badge('Pago') : badge('Pendente', 'error');

  function viewProDashboard() {
    const cs = proClientes(), fin = proFinance(), e = proEmpresa();
    const kpi = (l, ic, v, cls) => `<article class="card kpi ${cls === 'c-secondary' ? 'cheio' : ''}"><div class="row"><span class="label-sm muted">${l}</span>${icon(ic, cls || 'c-primary')}</div><p class="h-lg tnum ${cls === 'c-secondary' ? 'c-secondary' : ''}" style="font-size:${String(v).length > 9 ? 20 : 24}px">${v}</p></article>`;
    const week = 'Repasse de ' + new Date().toLocaleDateString('pt-MZ', { month: 'long', year: 'numeric', timeZone: 'Africa/Maputo' });
    const demoBanner = Backend.pro ? '' : `<div class="note">${icon('info')}<div class="stack-sm"><p class="label-sm">Dados de demonstração.${Backend.ready() ? ' Entre com a conta da sua empresa para ver clientes e repasses reais.' : ''}</p>${Backend.ready() ? '<button class="btn ghost" data-act="pro-login">Entrar com conta da empresa</button>' : ''}</div></div>`;
    const avisos = Backend.pro && Backend.pro.avisos && Backend.pro.avisos.length ? `<section class="stack"><h2 class="title">Falhas reportadas por clientes</h2>${Backend.pro.avisos.map(a => `<article class="card rowcard"><div class="stack-xs"><h3 class="title">${esc((a.cliente && a.cliente.nome) || 'Cliente')}</h3><p class="body muted">${esc(MOTIVOS[a.motivo] || 'Falha')} · reagendar até ${esc(new Date(a.prazo).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</p></div>${badge('Reagendar', 'warn')}</article>`).join('')}<p class="label-sm muted">Recolha o quanto antes e confirme com o código do cliente. Enquanto isso o repasse deste cliente fica retido.</p></section>` : '';
    const main = demoBanner + avisos + `<section class="stack"><div class="row"><h1 class="h-md">Resumo de <em>hoje</em></h1><span class="label-sm muted">${[...new Set(cs.map(c => zonaNome(c.zona)))].slice(0, 2).join(' · ')}</span></div>
      <div class="grid2">${kpi('Condomínios', 'apartment', cs.length)}${kpi('Repasse líquido', 'account_balance_wallet', money(fin.repasse), 'c-secondary')}
        ${kpi('Comissão (' + Math.round(pctDe(e) * 1000) / 10 + '%)', 'percent', money(fin.comissao))}${kpi('Avaliação', 'star', e.avaliacao.toFixed(1), 'c-tertiary')}</div></section>
      <section class="card rowcard"><div class="stack-xs"><h2 class="title">Confirmar recolha</h2><p class="body muted">Peça o código ao cliente e tire uma foto dos contentores.</p></div><button class="btn" data-act="confirmar-recolha">${icon('task_alt')} Confirmar</button></section>
      <section class="stack"><div class="row"><h2 class="title">Recolhas agendadas</h2><span class="badge num">${Math.min(3, cs.length)}</span></div>
        <div class="stack-sm">${cs.slice(0, 3).map(c => `<article class="card rowcard"><div class="stack-xs"><h3 class="title">${esc(c.nome)}</h3><p class="body muted">${esc(c.endereco)} · ${c.dias.join(', ')}</p></div>${pStatus(c)}</article>`).join('')}</div></section>
      <section class="stack"><h2 class="title">Repasses via Recolixo</h2>
        <article class="card rowcard"><div class="stack-xs"><h3 class="title">${week}</h3><p class="body muted tnum">Bruto ${money(fin.bruto)} · Taxa ${money(fin.comissao)}</p></div>
          <div class="stack-xs" style="align-items:flex-end"><span class="title c-secondary tnum">${money(fin.repasse)}</span>${badge('A transferir')}</div></article></section>`;
    return { cls: 'app', html: proShell('dashboard', main + provasPro(), dock({ act: 'novo-cliente', icon: 'add', label: 'Novo Cliente' }, { act: 'ir-rotas', icon: 'map', label: 'Abrir mapa de rotas' })) };
  }

  let cliQuery = '';
  function viewProClientes() {
    const q = cliQuery.toLowerCase();
    const cs = proClientes().filter(c => !q || c.nome.toLowerCase().includes(q) || c.endereco.toLowerCase().includes(q) || zonaNome(c.zona).toLowerCase().includes(q));
    const main = `<section class="stack"><div class="row"><h1 class="h-md">Clientes</h1><span class="label-sm muted tnum">${cs.length}</span></div>
      <div class="field"><label class="label-sm" for="cq" style="position:absolute;left:-9999px">Pesquisar clientes</label><input class="input" id="cq" type="search" placeholder="Pesquisar por nome, morada ou zona" value="${esc(cliQuery)}"></div>
      <div class="stack-sm" id="cli-list">${cs.map(c => `<article class="card rowcard"><div class="stack-xs" style="min-width:0"><h3 class="title">${esc(c.nome)}</h3><p class="body muted">${esc(c.endereco)} · ${esc(zonaNome(c.zona))}</p><p class="label-sm muted">${c.dias.join(', ')} · ${money(c.valor)}/mês</p></div>${pStatus(c)}</article>`).join('') || '<div class="card empty"><p class="body muted">Nenhum cliente encontrado.</p></div>'}</div></section>`;
    return { cls: 'app', html: proShell('clientes', main, dock({ act: 'novo-cliente', icon: 'add', label: 'Novo Cliente' })) };
  }

  let rotasModo = 'mapa', filtroParagens = 'lixo', inicioRota = null, mapaRota = null, aCarregar = false, rotaVista = null, pinos = [], pinosRotaId = null;
  function proRotas() { return Backend.pro ? Backend.pro.rotas : ROTAS_DEMO.concat(S.rotasExtra); }
  const rotaPorId = id => proRotas().find(r => String(r.id) === String(id));
  const kmPontos = ps => ps.reduce((a, p, i) => i ? a + Rota.km(ps[i - 1], p) : 0, 0);
  const txtPontos = ps => ps.length ? ps.length + (ps.length === 1 ? ' pino' : ' pinos') + (ps.length > 1 ? ' · ~' + kmPontos(ps).toFixed(1) + ' km em linha reta' : '') : 'Sem pinos no mapa';
  const iconePino = n => L.divIcon({ className: '', html: `<span class="pin-r"><b><i>${n}</i></b></span>`, iconSize: [44, 44], iconAnchor: [22, 40] });
  const linhaRota = { color: '#1E3A8A', weight: 3, opacity: .75 };

  /* Escolher os pinos de uma rota: tocar no mapa coloca, arrastar move, tocar no pino remove */
  const campoPinos = `<div class="field"><span class="label-sm muted" id="pr-l">Pinos da rota, por ordem de passagem</span>
      <div id="map-pinos" class="map map-fallback" role="group" aria-labelledby="pr-l"><span class="body">A carregar mapa…</span></div>
      <p class="label-sm muted">Toque no mapa para colocar um pino. Arraste para mover; toque no pino para o remover.</p>
      <div class="row"><span class="body tnum" id="pr-n" role="status"></span><button class="btn text" type="button" id="pr-u">Remover último</button></div>
      <button class="btn ghost" type="button" id="pr-g">${icon('my_location')} Pino na minha posição</button></div>`;
  function ligarPinos(iniciais, aoMudar) {
    const root = sheetEl; pinos = iniciais.map(p => p.slice());
    let camada = null, linha = null;
    const pintar = () => {
      root.querySelector('#pr-n').textContent = txtPontos(pinos);
      root.querySelector('#pr-u').disabled = !pinos.length;
      if (!camada) return;
      camada.clearLayers();
      linha = L.polyline(pinos, linhaRota).addTo(camada);
      pinos.forEach((p, i) => {
        const m = L.marker(p, { icon: iconePino(i + 1), draggable: true, title: 'Pino ' + (i + 1), alt: 'Pino ' + (i + 1) + ', tocar para remover' }).addTo(camada);
        m.on('drag', e => { pinos[i] = [e.latlng.lat, e.latlng.lng]; linha.setLatLngs(pinos); });
        m.on('dragend', () => { pintar(); if (aoMudar) aoMudar(pinos[i]); });
        m.on('click', () => { pinos.splice(i, 1); pintar(); });
      });
    };
    const juntar = p => {
      if (pinos.length >= 30) { toast('Uma rota pode ter até 30 pinos'); return; }
      pinos.push(p); pintar(); if (aoMudar) aoMudar(p);
    };
    root.querySelector('#pr-u').addEventListener('click', () => { pinos.pop(); pintar(); });
    root.querySelector('#pr-g').addEventListener('click', () => {
      toast('A obter a sua posição…');
      posicaoAtual().then(p => { if (sheetEl !== root) return; juntar(p); if (leafletMap) leafletMap.setView(p, 15); })
        .catch(() => toast('Não foi possível obter a posição. Ligue o GPS e autorize a localização.'));
    });
    pintar();
    loadLeaflet().then(ok => {
      if (sheetEl !== root) return;
      const box = root.querySelector('#map-pinos');
      if (!ok) { box.innerHTML = '<span class="body">Sem ligação ao mapa. Pode guardar agora e colocar os pinos depois.</span>'; return; }
      box.className = 'map'; box.innerHTML = '';
      leafletMap = L.map(box);
      if (pinos.length) leafletMap.fitBounds(pinos, { padding: [36, 36], maxZoom: 15 }); else leafletMap.setView([ZONAS[0].lat, ZONAS[0].lng], 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(leafletMap);
      camada = L.layerGroup().addTo(leafletMap);
      leafletMap.on('click', e => juntar([e.latlng.lat, e.latlng.lng]));
      pintar();
      setTimeout(() => { if (sheetEl === root && leafletMap) leafletMap.invalidateSize(); }, 250);
    });
  }
  const pinosLimpos = () => pinos.map(p => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]);
  function verRota(id) { rotaVista = id; rotasModo = 'mapa'; closeSheet(); render(); }

  const temPonto = c => c.lat != null && c.lng != null;
  // ponto igual ao centro da zona = o cliente só escolheu a zona, não marcou a porta
  const aproximado = c => ZONAS.some(z => Math.abs(z.lat - c.lat) < 1e-6 && Math.abs(z.lng - c.lng) < 1e-6);
  function paragens() {
    const hoje = DIAS_CURTOS[new Date().getDay()];
    const cs = proClientes().map(c => c.id === 'me' ? Object.assign({}, c, { lat: S.latlng && S.latlng[0], lng: S.latlng && S.latlng[1], lixo: !!S.lixo }) : c)
      .filter(c => !c.recolhido && (c.lixo || c.falha || (filtroParagens === 'hoje' && (c.agendado === undefined ? c.dias.includes(hoje) : c.agendado))));
    const com = cs.filter(temPonto);
    const r = Rota.otimizar(com.map(c => [c.lat, c.lng]), inicioRota);
    return { ordem: r.ordem.map(i => com[i]), km: r.km, sem: cs.filter(c => !temPonto(c)) };
  }
  const navUrl = c => 'https://www.google.com/maps/dir/?api=1&destination=' + c.lat + ',' + c.lng + '&travelmode=driving';
  function paragemCard(c, n) {
    const tel = String(c.telefone || '').replace(/[^\d+]/g, '');
    return `<article class="card stack-sm"><div class="row gap-md" style="justify-content:flex-start;align-items:flex-start">${n ? `<span class="pin-n ${c.lixo ? '' : 'agenda'}" aria-label="Paragem ${n}">${n}</span>` : ''}
      <div class="stack-xs grow" style="min-width:0"><h3 class="title">${esc(c.nome)}</h3><p class="body muted">${esc(c.endereco)}${c.zona ? ' · ' + esc(zonaNome(c.zona)) : ''}</p>
      ${c.nota ? `<p class="body">${esc(c.nota)}</p>` : ''}<p class="label-sm muted">${c.lixo ? 'Lixo marcado' + (c.desde ? ' · ' + esc(fmtQuando(c.desde)) : '') : c.falha ? 'Falha por reagendar' : 'Dia agendado'}${n && aproximado(c) ? ' · ponto aproximado, confirme por telefone' : ''}</p></div></div>
      <div class="row" style="justify-content:flex-start;gap:var(--g-sm);flex-wrap:wrap">${n ? `<a class="btn ghost nav-btn" href="${navUrl(c)}" target="_blank" rel="noopener">${icon('navigation')} Navegar</a>` : ''}${tel ? `<a class="btn ghost nav-btn" href="tel:${tel}">${icon('call')} Ligar</a>` : ''}<button class="btn nav-btn" data-act="confirmar-recolha">${icon('task_alt')} Recolher</button></div></article>`;
  }
  function viewProRotas() {
    const rs = proRotas(), p = paragens(), n = p.ordem.length, rv = rotaVista != null && rotaPorId(rotaVista);
    const tab = (act, v, on, txt) => `<button role="tab" aria-selected="${on}" data-act="${act}" data-v="${v}">${txt}</button>`;
    const mapa = `<div class="seg" role="tablist" aria-label="Que paragens mostrar">${tab('rfiltro', 'lixo', filtroParagens === 'lixo', 'Com lixo marcado')}${tab('rfiltro', 'hoje', filtroParagens === 'hoje', 'Também os de hoje')}</div>
      <section class="card flush" aria-label="Mapa das paragens"><div id="map-rota" class="map map-rota map-fallback"><span class="body">A carregar mapa…</span></div>
        <div class="card-foot row"><span class="body tnum">${n} ${n === 1 ? 'paragem' : 'paragens'}${n > 1 || (n && inicioRota) ? ' · ~' + p.km.toFixed(1) + ' km em linha reta' : ''}</span>
        <button class="btn text" data-act="atualizar-rota">Atualizar</button></div>
        ${rv ? `<div class="card-foot row"><div class="stack-xs" style="min-width:0"><span class="title">${esc(rv.nome)}</span><span class="label-sm muted tnum">${txtPontos(rv.pontos || [])}</span></div><button class="btn text" data-act="rota-ocultar">Ocultar</button></div>` : ''}</section>
      <button class="btn ghost" data-act="rota-gps">${icon('my_location')} ${inicioRota ? 'Rota a partir da minha posição (atualizar)' : 'Começar da minha posição'}</button>
      <section class="stack" aria-label="Paragens por ordem"><h2 class="title">Paragens por ordem</h2>
        ${n ? p.ordem.map((c, i) => paragemCard(c, i + 1)).join('') : `<div class="card empty"><p class="body muted">${filtroParagens === 'lixo' ? 'Nenhum cliente marcou lixo para recolha.' : 'Sem recolhas para hoje.'}</p></div>`}
        ${p.sem.length ? `<h2 class="title">Sem ponto no mapa</h2>${p.sem.map(c => paragemCard(c, 0)).join('')}` : ''}</section>`;
    const lista = `<section class="stack"><h2 class="title">Rotas programadas</h2><div class="stack-sm">${rs.map(r => `<article class="card"><header class="row"><h3 class="title">${esc(r.nome)}</h3>${r.ativa ? badge('Ativa') : badge('Pausada', 'neutral')}</header>
        <div class="row"><p class="body muted">${r.zonas.map(zonaNome).join(' + ')} · ${r.dias.join(', ')}</p><span class="mono muted">${esc(r.hora)}</span></div>
        <p class="label-sm muted tnum">${txtPontos(r.pontos || [])}</p>
        <div class="row" style="justify-content:flex-start;gap:var(--g-sm);flex-wrap:wrap">${(r.pontos || []).length ? `<button class="btn ghost nav-btn" data-act="rota-ver" data-id="${esc(String(r.id))}">${icon('map')} Ver no mapa</button>` : ''}${motorista() || ROTAS_DEMO.includes(r) ? '' : `<button class="btn ghost nav-btn" data-act="rota-pinos" data-id="${esc(String(r.id))}">${icon('add_location_alt')} ${(r.pontos || []).length ? 'Editar pinos' : 'Colocar pinos'}</button>`}</div></article>`).join('')}</div></section>`;
    const main = `<section class="row"><div class="stack-xs"><h1 class="h-md">Rotas em <em>${CONFIG.cidade}</em></h1><span class="label-sm muted">${rs.filter(r => r.ativa).length} ${rs.filter(r => r.ativa).length === 1 ? 'rota ativa' : 'rotas ativas'}</span></div>
      <div class="seg" role="tablist" aria-label="Modo de visualização">${tab('rmodo', 'mapa', rotasModo === 'mapa', icon('map') + 'Mapa')}${tab('rmodo', 'lista', rotasModo === 'lista', icon('list') + 'Rotas')}</div></section>
      ${rotasModo === 'mapa' ? mapa : lista}`;
    return { cls: 'app', html: proShell('rotas', main, motorista() ? '' : dock({ act: 'nova-rota', icon: 'add_road', label: 'Nova Rota' })) };
  }
  function montarMapaRota() {
    if (mapaRota) { try { mapaRota.remove(); } catch (e) { /* ok */ } mapaRota = null; }
    if (!document.getElementById('map-rota')) return;
    loadLeaflet().then(ok => {
      const box = document.getElementById('map-rota'); if (!box || box._leaflet_id) return;
      if (!ok) { box.innerHTML = '<span class="body">Sem ligação ao mapa. A lista abaixo continua ordenada.</span>'; return; }
      box.className = 'map map-rota'; box.innerHTML = '';
      mapaRota = L.map(box);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapaRota);
      const p = paragens(), linha = inicioRota ? [inicioRota] : [];
      p.ordem.forEach((c, i) => {
        linha.push([c.lat, c.lng]);
        const ic = L.divIcon({ className: '', html: `<span class="pin-n ${c.lixo ? '' : 'agenda'}">${i + 1}</span>`, iconSize: [32, 32], iconAnchor: [16, 16] });
        L.marker([c.lat, c.lng], { icon: ic, title: c.nome, alt: 'Paragem ' + (i + 1) + ': ' + c.nome }).addTo(mapaRota).bindPopup(`<strong>${esc(c.nome)}</strong><br>${esc(c.endereco)}<br><a href="${navUrl(c)}" target="_blank" rel="noopener">Navegar</a>`);
      });
      if (inicioRota) L.circleMarker(inicioRota, { radius: 8, color: '#fff', weight: 3, fillColor: '#006B2C', fillOpacity: 1 }).addTo(mapaRota).bindPopup('A sua posição');
      if (linha.length > 1) L.polyline(linha, { color: '#006B2C', weight: 3, opacity: .7, dashArray: '6 6' }).addTo(mapaRota);
      const rv = rotaVista != null && rotaPorId(rotaVista), pr = (rv && rv.pontos) || [];
      if (pr.length) {
        L.polyline(pr, linhaRota).addTo(mapaRota);
        pr.forEach((c, i) => L.marker(c, { icon: iconePino(i + 1), title: rv.nome + ' · pino ' + (i + 1), alt: rv.nome + ', pino ' + (i + 1) }).addTo(mapaRota)
          .bindPopup(`<strong>${esc(rv.nome)}</strong><br>Pino ${i + 1}<br><a href="${navUrl({ lat: c[0], lng: c[1] })}" target="_blank" rel="noopener">Navegar</a>`));
      }
      if (pr.length) mapaRota.fitBounds(pr, { padding: [36, 36], maxZoom: 15 });
      else if (linha.length) mapaRota.fitBounds(linha, { padding: [28, 28], maxZoom: 15 }); else mapaRota.setView([ZONAS[0].lat, ZONAS[0].lng], 13);
    });
  }
  function recarregarPro() {
    if (!Backend.pro || aCarregar) return Promise.resolve();
    aCarregar = true;
    return Backend.loadPro().then(render).catch(() => toast('Não foi possível atualizar')).finally(() => { aCarregar = false; });
  }

  function proVeiculos() { return Backend.pro ? Backend.pro.veiculos : VEICULOS_DEMO.concat(S.veiculosExtra); }
  function viewProVeiculos() {
    const vs = proVeiculos();
    const main = `<section class="stack"><div class="row"><h1 class="h-md">Veículos</h1><span class="label-sm muted tnum">${vs.length}</span></div>
      <div class="stack-sm">${vs.map(v => `<article class="card rowcard"><div class="row gap-md"><div class="tile sm">${icon(v.tipo === 'Camião' ? 'local_shipping' : 'airport_shuttle')}</div>
        <div class="stack-xs"><h3 class="title mono" style="font-size:14px">${esc(v.placa)}</h3><p class="body muted">${esc(v.tipo)} · ${esc(v.capacidade)}</p></div></div>
        ${v.status === 'ativo' ? badge('Ativo') : badge('Manutenção', 'warn')}</article>`).join('')}</div></section>`;
    return { cls: 'app', html: proShell('veiculos', main, dock({ act: 'novo-veiculo', icon: 'add', label: 'Novo Veículo' })) };
  }

  /* ---------- Formulários (folhas) ---------- */
  function formSheet(titulo, form, campos, botao) {
    openSheet(`<div class="row"><h2 class="h-md">${titulo}</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
      <form class="stack" data-form="${form}">${campos}<button class="btn" type="submit">${botao}</button></form>`);
  }
  const chipGroup = (name, items) => `<div class="chips" data-chips="${name}">${items.map(([v, t]) => `<button type="button" class="chip" data-v="${v}" aria-pressed="false">${esc(t)}</button>`).join('')}</div>`;
  const zonaOptions = () => ZONAS.map(z => `<option value="${z.id}">${esc(z.nome)}</option>`).join('');

  /* ============ Router ============ */
  function route() {
    const p = (location.hash.replace(/^#\/?/, '') || '').split('/');
    let [area, sec, a, b] = p;
    if (MODE !== 'ambos') {
      if (!booted) return viewSplash();
      if (MODE === 'cliente') {
        if (Backend.ready() && !Backend.session && (CONFIG.smsObrigatorio || !S.loginSkip)) return viewLogin();
        if (area !== 'cliente') { area = 'cliente'; sec = S.sub ? 'inicio' : 'empresas'; }
      } else {
        if (Backend.ready() && !Backend.pro && !S.demoPro) return viewProLogin();
        area = 'provedor';
      }
    }
    if (area === 'cliente') {
      if (sec === 'pagar') return viewPagar(a, b);
      return ({ inicio: viewClienteInicio, empresas: viewClienteEmpresas, faturas: viewClienteFaturas, perfil: viewClientePerfil }[sec] || viewClienteInicio)();
    }
    if (area === 'provedor') {
      if (motorista()) return viewProRotas();
      return ({ dashboard: viewProDashboard, clientes: viewProClientes, rotas: viewProRotas, veiculos: viewProVeiculos }[sec] || viewProDashboard)();
    }
    return viewEntrada();
  }
  function render() {
    const v = route();
    $app.className = v.cls; $app.innerHTML = v.html;
    montarMapaRota();
    document.title = MODE === 'recolhedor' ? 'Recolixo Recolhedor' : MODE === 'cliente' ? 'Recolixo — Recolha de lixo na sua zona' : 'Recolixo — ' + (location.hash.includes('provedor') ? 'Empresa de recolha' : location.hash.includes('cliente') ? 'Cliente' : 'Recolha de lixo na sua zona');
  }
  let keepSheet = false;
  window.addEventListener('hashchange', () => { if (!keepSheet) closeSheet(); keepSheet = false; render(); window.scrollTo(0, 0); if (location.hash.includes('provedor/rotas')) recarregarPro(); });

  /* ============ Eventos ============ */
  const ACT = {
    async 'ver-prova'(el) {
      try { const url = await Backend.verFoto(el.dataset.foto); window.open(url, '_blank', 'noopener'); }
      catch (x) { toast(x.message); }
    },
    close: closeSheet,
    mapa: openMapSheet,
    reset() { if (confirm('Repor todos os dados de demonstração neste dispositivo?')) { S = Object.assign({}, DEFAULT_STATE); save(); location.hash = '#/'; render(); toast('Dados repostos'); } },
    metodo(el) { pay.metodo = el.dataset.v; render(); },
    pagar(el) { doPay(el.dataset.modo, el.dataset.id); },
    ordenar() {
      openSheet(`<div class="row"><h2 class="h-md">Ordenar empresas</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
        <div class="stack-sm"><button class="method" data-act="sort" data-v="preco" aria-pressed="${sortBy === 'preco'}"><span class="title">Preço mais baixo</span>${icon(sortBy === 'preco' ? 'check_circle' : 'radio_button_unchecked', 'check fill')}</button>
        <button class="method" data-act="sort" data-v="nota" aria-pressed="${sortBy === 'nota'}"><span class="title">Melhor avaliação</span>${icon(sortBy === 'nota' ? 'check_circle' : 'radio_button_unchecked', 'check fill')}</button></div>`);
    },
    sort(el) { sortBy = el.dataset.v; closeSheet(); render(); },
    pedido() {
      if (!S.sub) { toast('Escolha primeiro uma empresa de recolha'); return; }
      const e = empresaById(S.sub.empresaId);
      openSheet(`<div class="row"><h2 class="h-md">Solicitar recolha extra</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
        <p class="body muted">Pedido enviado a ${esc(e.nome)}. Valor e disponibilidade são confirmados pela empresa.</p>
        <form class="stack" data-form="pedido"><div class="field"><label for="pd-n">O que precisa de recolher?</label><textarea class="input" id="pd-n" name="nota" rows="3" placeholder="Ex.: entulho de obras, 6 sacos grandes"></textarea></div><button class="btn" type="submit">Enviar pedido</button></form>`);
    },
    avaliar() {
      if (!S.sub) { toast('Só pode avaliar depois de escolher uma empresa'); return; }
      let n = (S.avaliacao && S.avaliacao.n) || 0;
      const stars = () => [1, 2, 3, 4, 5].map(i => `<button type="button" class="${i <= n ? 'on' : ''}" data-act="estrela" data-v="${i}" aria-label="${i} estrelas">${icon('star', i <= n ? 'fill' : '')}</button>`).join('');
      openSheet(`<div class="row"><h2 class="h-md">Avaliar serviço</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
        <div class="stars" id="stars">${stars()}</div><button class="btn" id="ev-ok">Enviar avaliação</button>`, root => {
          root.addEventListener('click', e => {
            const b = e.target.closest('[data-act=estrela]');
            if (b) { n = Number(b.dataset.v); root.querySelector('#stars').innerHTML = stars(); }
          });
          root.querySelector('#ev-ok').addEventListener('click', () => {
            if (!n) { toast('Escolha de 1 a 5 estrelas'); return; }
            S.avaliacao = { n, em: Date.now() }; save(); if (Backend.session && S.sub) sync(Backend.avaliar(S.sub.empresaId, n)); closeSheet(); toast('Obrigado pela avaliação!');
          });
        });
    },
    'entrar-sms'() { closeSheet(); S.loginSkip = false; save(); login.step = 'tel'; login.erro = ''; render(); },
    'conf-recolha'() {
      const r = S.ultimaRecolha; if (!r || !Backend.session) return;
      Backend.confirmarMinhaRecolha(r.id).then(() => { r.conf = new Date().toISOString(); save(); render(); toast('Recolha confirmada. Obrigado!'); }).catch(x => toast(x.message));
    },
    falha() {
      if (!S.sub) { toast('Só pode reportar falhas depois de escolher uma empresa'); return; }
      if (!Backend.session) {
        openSheet(`<div class="row"><h2 class="h-md">Reportar falha</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
          <div class="note">${icon('info')}<p class="label-sm">Para reportar uma falha precisa de ter sessão iniciada com o seu telemóvel (código SMS), para o Recolixo reter o repasse da sua fatura.</p></div>
          ${Backend.ready() ? '<button class="btn" data-act="entrar-sms">Entrar com o telemóvel</button>' : '<p class="label-sm muted">Sem ligação ao Recolixo neste momento. Tente novamente quando tiver internet.</p>'}`);
        return;
      }
      const e = empresaById(S.sub.empresaId);
      openSheet(`<div class="row"><h2 class="h-md">Reportar falha de recolha</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
        <p class="body muted">${esc(e.nome)} · ${esc(e.dias.join(' · '))}</p>
        <form class="stack" data-form="falha"><fieldset class="stack-sm" style="border:0;padding:0;margin:0"><legend class="label-sm muted">O que aconteceu?</legend>
          ${Object.entries(MOTIVOS).map(([v, t], i) => `<label class="card rowcard" style="cursor:pointer"><span class="body">${t}</span><input type="radio" name="motivo" value="${v}" ${i === 0 ? 'checked' : ''}></label>`).join('')}</fieldset>
          <div class="field"><label for="f-d">Detalhes (opcional)</label><textarea class="input" id="f-d" name="detalhe" rows="3" maxlength="500" placeholder="Ex.: os contentores continuam cheios no portão"></textarea></div>
          <div class="note">${icon('info')}<p class="label-sm">Ao enviar, a empresa é avisada e tem ${CONFIG.prazoReagendarH} horas para reagendar a recolha. Entretanto, o Recolixo retém o repasse de ${esc(e.nome)} deste mês.</p></div>
          <p class="label-sm c-error" id="f-err" hidden></p><button class="btn" type="submit">Enviar e reter repasse</button></form>`);
    },
    alertas() {
      openSheet(`<div class="row"><h2 class="h-md">Alertas WhatsApp e SMS</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
        <form class="stack" data-form="alertas">
          <label class="card rowcard" style="cursor:pointer"><div class="stack-xs"><span class="title">WhatsApp</span><span class="body muted">Lembrete na véspera da recolha, às 18:00</span></div><input type="checkbox" name="whats" ${S.avisoWhats !== false ? 'checked' : ''}></label>
          <label class="card rowcard" style="cursor:pointer"><div class="stack-xs"><span class="title">SMS de cobrança</span><span class="body muted">Link de pagamento quando a fatura vence</span></div><input type="checkbox" name="sms" ${S.avisoSms !== false ? 'checked' : ''}></label>
          <div class="note">${icon('info')}<p class="label-sm">As suas preferências ficam guardadas, mas o envio de mensagens só começa quando o Recolixo ligar o serviço de mensagens.</p></div>
          <button class="btn" type="submit">Guardar preferências</button></form>`);
    },
    'confirmar-recolha'() {
      if (!Backend.pro) { toast('Entre com a conta da empresa para confirmar recolhas'); return; }
      let cli = null, foto = null, fotoData = null, fotoEstado = '', busy = false;
      const paint = root => {
        root.querySelector('#cr-body').innerHTML = `
          <div class="field"><label for="cr-c">Código do cliente</label><div class="row" style="gap:var(--g-sm)"><input class="input mono" id="cr-c" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="A1B2C3" value="${cli ? esc(cli.codigo) : ''}" ${cli ? 'readonly' : ''}><button type="button" class="btn ghost" id="cr-v" ${cli ? 'hidden' : ''}>Verificar</button></div></div>
          ${cli ? `<article class="card rowcard"><div class="stack-xs"><span class="label-sm c-primary">Paragem atual</span><h3 class="title">${esc(cli.nome)}</h3><p class="body muted">${esc(cli.endereco || '')}</p></div>${badge('Código válido')}</article>
          <div class="field"><label for="cr-f">Foto dos contentores (opcional)</label><input class="input" id="cr-f" type="file" accept="image/*" capture="environment">${foto ? `<span class="label-sm c-primary">Foto pronta a enviar</span><p class="label-sm muted">${esc(fotoEstado)}</p>` : ''}</div>
          <button class="btn" id="cr-ok" ${busy ? 'disabled' : ''}>${icon('task_alt')} Confirmar recolha concluída</button>` : ''}
          <p class="label-sm c-error" id="cr-err" hidden></p>`;
      };
      openSheet(`<div class="row"><h2 class="h-md">Confirmar recolha</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div><div class="stack" id="cr-body"></div>`, root => {
        paint(root);
        const err = m => { const x = root.querySelector('#cr-err'); x.textContent = m; x.hidden = !m; };
        root.addEventListener('click', ev => {
          if (ev.target.closest('#cr-v')) {
            const c = root.querySelector('#cr-c').value.trim().toUpperCase(); if (!c) { err('Escreva o código do cliente.'); return; }
            Backend.verificarCodigo(c).then(r => { cli = Object.assign({ codigo: c }, r); paint(root); }).catch(x => err(x.message));
          }
          if (ev.target.closest('#cr-ok') && !busy) {
            busy = true; err(''); root.querySelector('#cr-ok').disabled = true;
            Backend.confirmarRecolha(cli.codigo, foto, fotoData).then(() => { closeSheet(); toast('Recolha confirmada'); recarregarPro(); }).catch(x => { busy = false; root.querySelector('#cr-ok').disabled = false; err(x.message); });
          }
        });
        root.addEventListener('change', async ev => {
          if (ev.target.id !== 'cr-f' || !ev.target.files[0]) return;
          const file = ev.target.files[0];
          const [data, blob] = await Promise.all([file.arrayBuffer().then(lerDataFoto).catch(() => null), comprimirFoto(file).catch(() => null)]);
          if (!blob) { err('Não foi possível ler a foto.'); return; }
          foto = blob; fotoData = data;
          const hoje = new Date().toLocaleDateString('pt-MZ', { timeZone: 'Africa/Maputo' });
          if (!data) fotoEstado = 'Sem data nos metadados: a recolha fica à espera da confirmação do cliente.';
          else if (data.toLocaleDateString('pt-MZ', { timeZone: 'Africa/Maputo' }) === hoje) fotoEstado = 'Foto de hoje: a recolha fica validada.';
          else fotoEstado = 'A foto não é de hoje: não valida a recolha. Tire uma foto nova.';
          err(''); paint(root);
        });
      });
    },
    'sair-pro'() { S.demoPro = false; save(); Backend.proLogout().catch(() => {}).then(() => { location.hash = '#/'; render(); toast('Sessão terminada'); }); },
    'pro-demo'() { S.demoPro = true; save(); render(); },
    'sair-cli'() { Backend.cliLogout().catch(() => {}).then(() => { S = Object.assign({}, DEFAULT_STATE); save(); location.hash = '#/'; login.step = 'tel'; login.tel = ''; login.erro = ''; render(); toast('Sessão terminada'); }); },
    'sms-skip'() { S.loginSkip = true; save(); Backend.skipSms().catch(() => {}).then(() => { render(); }); render(); },
    'sms-voltar'() { login.step = 'tel'; login.erro = ''; render(); },
    'sms-reenviar'() {
      esperarReenvio(); login.erro = ''; render();
      Backend.smsSend(login.tel).catch(x => { login.erro = x.message; render(); });
    },
    'pro-login'() {
      openSheet(`<div class="row"><h2 class="h-md">Conta da empresa</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
        <form class="stack" data-form="pro-login"><div class="field"><label for="pl-e">Email</label><input class="input" id="pl-e" name="email" type="email" required autocomplete="username"></div>
        <div class="field"><label for="pl-p">Palavra-passe</label><input class="input" id="pl-p" name="password" type="password" required autocomplete="current-password"></div>
        <span class="err label-sm" id="pl-err" style="color:var(--error)" hidden></span><button class="btn" type="submit">Entrar</button></form>`);
    },
    'novo-cliente'() {
      if (Backend.pro) { // clientes chegam pelo app: partilhar o link/QR da zona
        const base = location.origin + location.pathname.replace(/[^/]*$/, '') + 'cliente.html';
        openSheet(`<div class="row"><h2 class="h-md">Convidar clientes</h2><button class="icon-btn" aria-label="Fechar" data-act="close">${icon('close')}</button></div>
          <p class="body muted">Os clientes registam-se pela app. Use um link por zona nas brochuras de QR code.</p>
          <div class="stack-sm">${ZONAS.map(z => `<div class="card"><span class="label-lg">${esc(z.nome)}</span><span class="mono muted" style="word-break:break-all">${esc(base)}?zona=${esc(z.id)}</span></div>`).join('')}</div>`);
        return;
      }
      formSheet('Novo cliente', 'cliente', `
        <div class="field"><label for="nc-n">Nome</label><input class="input" id="nc-n" name="nome" required placeholder="Condomínio Mar Azul"></div>
        <div class="field"><label for="nc-e">Morada</label><input class="input" id="nc-e" name="endereco" required placeholder="Av. Marginal, 120"></div>
        <div class="field"><label for="nc-z">Zona</label><select class="input" id="nc-z" name="zona">${zonaOptions()}</select></div>`, 'Adicionar cliente');
    },
    'nova-rota'() {
      formSheet('Nova rota', 'rota', `
        <div class="field"><label for="nr-n">Nome da rota</label><input class="input" id="nr-n" name="nome" required placeholder="Rota Costa do Sol"></div>
        ${campoPinos}
        <div class="field"><label>Zonas</label>${chipGroup('zonas', ZONAS.map(z => [z.id, z.nome]))}</div>
        <div class="field"><label>Dias</label>${chipGroup('dias', DIAS.map(d => [d, d]))}</div>
        <div class="field"><label for="nr-h">Hora de saída</label><input class="input" id="nr-h" name="hora" type="time" value="07:30" required></div>
        <div class="field"><label for="nr-v">Veículo</label><select class="input" id="nr-v" name="placa">${proVeiculos().filter(v => v.status === 'ativo').map(v => `<option>${esc(v.placa)}</option>`).join('')}</select></div>`, 'Criar rota');
      ligarPinos([], p => { // a zona do pino fica logo escolhida
        const z = zonaMaisPerto(p[0], p[1]), b = z && sheetEl.querySelector('[data-chips="zonas"] [data-v="' + z.id + '"]');
        if (b) b.setAttribute('aria-pressed', 'true');
      });
    },
    'rota-ver'(el) { verRota(el.dataset.id); window.scrollTo(0, 0); },
    'rota-ocultar'() { rotaVista = null; render(); },
    'rota-pinos'(el) {
      const r = rotaPorId(el.dataset.id); if (!r) return;
      pinosRotaId = r.id;
      formSheet('Pinos · ' + esc(r.nome), 'rota-pinos', campoPinos, 'Guardar pinos');
      ligarPinos(r.pontos || []);
    },
    'novo-veiculo'() {
      formSheet('Novo veículo', 'veiculo', `
        <div class="field"><label for="nv-p">Matrícula</label><input class="input mono" id="nv-p" name="placa" required placeholder="ABC-123-MC" style="text-transform:uppercase"></div>
        <div class="field"><label for="nv-t">Tipo</label><select class="input" id="nv-t" name="tipo"><option>Camião</option><option>Carrinha</option></select></div>
        <div class="field"><label for="nv-c">Capacidade</label><input class="input" id="nv-c" name="capacidade" required placeholder="3 ton"></div>`, 'Adicionar veículo');
    },
    rfiltro(el) { filtroParagens = el.dataset.v; render(); },
    'atualizar-rota'() { if (!Backend.pro) { toast('Dados de demonstração'); return; } recarregarPro().then(() => toast('Paragens atualizadas')); },
    'rota-gps'() {
      toast('A obter a sua posição…');
      posicaoAtual().then(ll => { inicioRota = ll; render(); toast('Rota ordenada a partir da sua posição'); }).catch(() => toast('Não foi possível obter a posição. Ligue o GPS e autorize a localização.'));
    },
    'lixo-marcar'() {
      if (!S.sub) { toast('Subscreva primeiro uma empresa'); return; }
      const fim = () => { S.lixo = { em: new Date().toISOString(), empresaId: S.sub.empresaId }; save(); render(); toast('Lixo marcado. A empresa já vê o seu ponto.'); };
      if (!Backend.session) { fim(); return; }
      Backend.saveProfile().then(() => Backend.pedido(S.sub.empresaId, '')).then(fim).catch(e => toast(/limite/.test(e.message || '') ? 'Atingiu o limite de 5 pedidos por dia.' : 'O lixo não ficou marcado. Verifique a ligação e tente de novo.'));
    },
    'lixo-cancelar'() {
      const fim = () => { S.lixo = null; save(); render(); toast('Marcação cancelada'); };
      if (!Backend.session) { fim(); return; }
      Backend.cancelarPedido().then(fim).catch(() => toast('Não foi possível cancelar. Tente de novo.'));
    },
    'ir-rotas'() { location.hash = '#/provedor/rotas'; },
    rmodo(el) { rotasModo = el.dataset.v; render(); }
  };

  document.addEventListener('click', e => {
    const chip = e.target.closest('[data-chips] .chip');
    if (chip) { chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true')); return; }
    const go = e.target.closest('[data-go]');
    if (go && !go.disabled) { closeSheet(); if (location.hash === go.dataset.go) render(); else location.hash = go.dataset.go; return; }
    const a = e.target.closest('[data-act]');
    if (a && ACT[a.dataset.act]) { e.preventDefault(); ACT[a.dataset.act](a, e); }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'pay-tel') { pay.tel = e.target.value.replace(/[^\d ]/g, ''); const er = document.getElementById('pay-err'); if (er) er.hidden = true; }
    if (e.target.id === 'cq') {
      cliQuery = e.target.value; const pos = e.target.selectionStart; render();
      const i = document.getElementById('cq'); if (i) { i.focus(); i.setSelectionRange(pos, pos); }
    }
  });

  document.addEventListener('submit', e => {
    const f = e.target.closest('[data-form]'); if (!f) return;
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f).entries());
    const pressed = n => [...f.querySelectorAll(`[data-chips="${n}"] .chip[aria-pressed="true"]`)].map(c => c.dataset.v);
    switch (f.dataset.form) {
      case 'perfil':
        S.nome = d.nome.trim(); S.telefone = d.telefone.trim(); S.endereco = d.endereco.trim(); save(); render(); toast('Perfil guardado'); sync(Backend.saveProfile()); break;
      case 'falha': {
        const er = document.getElementById('f-err'), btn = f.querySelector('button[type=submit]'); btn.disabled = true; er.hidden = true;
        Backend.reportarFalha(d.motivo, d.detalhe).then(r => {
          S.ocorrencia = { id: r.id, estado: r.estado, motivo: d.motivo, valor_retido: r.valor_retido }; save(); closeSheet(); render();
          toast(r.estado === 'retido' ? 'Falha enviada; repasse retido' : 'Falha registada');
        }).catch(x => { btn.disabled = false; er.textContent = x.message; er.hidden = false; });
        break;
      }
      case 'alertas':
        S.avisoWhats = !!d.whats; S.avisoSms = !!d.sms; save(); closeSheet(); toast('Preferências guardadas'); if (Backend.session) sync(Backend.saveProfile()); break;
      case 'pedido':
        if (S.sub) S.lixo = { em: new Date().toISOString(), empresaId: S.sub.empresaId };
        S.pedidos.push({ data: new Date().getDate() + ' ' + MESES[new Date().getMonth()], nota: d.nota.trim() }); save(); if (Backend.session && S.sub) sync(Backend.pedido(S.sub.empresaId, d.nota.trim())); closeSheet(); render(); toast('Pedido enviado à empresa'); break;
      case 'cliente':
        S.clientesExtra.push({ id: uid('c'), nome: d.nome.trim(), endereco: d.endereco.trim(), zona: d.zona, dias: empresaById(CONFIG.providerId).dias, valor: empresaById(CONFIG.providerId).preco, pago: false }); save(); closeSheet(); render(); toast('Cliente adicionado'); break;
      case 'sms-send': {
        const tel = d.tel.replace(/\D/g, '');
        if (!/^8[2-7]\d{7}$/.test(tel)) { login.tel = d.tel; login.erro = 'Número inválido. Use 9 dígitos, por exemplo 84 123 4567.'; render(); return; }
        login.tel = tel; login.erro = ''; login.busy = true; render();
        Backend.smsSend(tel).then(() => { login.busy = false; login.step = 'code'; esperarReenvio(); render(); })
          .catch(x => { login.busy = false; login.erro = /provider|sms|phone/i.test(x.message) ? 'O envio de SMS ainda não está activo. Use "Continuar sem código" por agora.' : x.message; render(); });
        break;
      }
      case 'sms-verify':
        login.busy = true; login.erro = ''; render();
        Backend.smsVerify(login.tel, d.code).then(() => { S.telefone = login.tel; S.loginSkip = false; login.busy = false; save(); sync(Backend.saveProfile()); render(); })
          .catch(x => { login.busy = false; login.erro = x.message; render(); });
        break;
      case 'pro-login': {
        const er = document.getElementById('pl-err'); er.hidden = true;
        Backend.proLogin(d.email.trim(), d.password).then(() => { closeSheet(); render(); toast('Sessão iniciada'); }).catch(x => { er.textContent = x.message; er.hidden = false; });
        break;
      }
      case 'rota': {
        const zonas = pressed('zonas'), dias = pressed('dias');
        if (!zonas.length || !dias.length) { toast('Escolha pelo menos uma zona e um dia'); return; }
        if (Backend.pro) { Backend.addRota({ nome: d.nome.trim(), zonas, dias, hora: d.hora, placa: d.placa, pontos: pinosLimpos() }).then(id => { verRota(id); toast('Rota criada'); }).catch(x => toast('Erro: ' + x.message)); return; }
        const nova = { id: uid('r'), nome: d.nome.trim(), zonas, dias, hora: d.hora, placa: d.placa, ativa: true, pontos: pinosLimpos() };
        S.rotasExtra.push(nova); save(); verRota(nova.id); toast('Rota criada'); break;
      }
      case 'rota-pinos': {
        const id = pinosRotaId, ps = pinosLimpos();
        if (Backend.pro) { Backend.pontosRota(id, ps).then(() => { verRota(id); toast('Pinos guardados'); }).catch(x => toast('Erro: ' + x.message)); return; }
        const r = S.rotasExtra.find(x => x.id === id); if (r) { r.pontos = ps; save(); }
        verRota(id); toast('Pinos guardados'); break;
      }
      case 'veiculo':
        if (Backend.pro) { Backend.addVeiculo({ placa: d.placa.trim().toUpperCase(), tipo: d.tipo, capacidade: d.capacidade.trim() }).then(() => { closeSheet(); render(); toast('Veículo adicionado'); }).catch(x => toast('Erro: ' + x.message)); return; }
        S.veiculosExtra.push({ id: uid('v'), placa: d.placa.trim().toUpperCase(), tipo: d.tipo, capacidade: d.capacidade.trim(), status: 'ativo' }); save(); closeSheet(); render(); toast('Veículo adicionado'); break;
    }
  });

  render();
  if (MODE !== 'ambos') setTimeout(() => { if (!booted) { booted = true; render(); } }, 4000); // sem rede: segue em modo local
  Backend.init(() => S, save, MODE).then(ok => {
    booted = true;
    if (!ok) { if (MODE !== 'ambos') render(); return; }
    if (S.origem === 'QR' && S.zona && !S.qrLogged && Backend.session) { S.qrLogged = true; save(); sync(Backend.qr(S.zona, S.brochura)); }
    if (!sheetEl) render();
  });
})();
