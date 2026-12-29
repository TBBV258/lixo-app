/* Recolixo SuperAdmin — controlo de utilizadores, repasses às empresas e brochuras QR.
   Toda a autorização está no servidor (funções admin_* só respondem a superadmins); esta página só apresenta e chama essas funções.
   Nota: "Registar repasse" regista a transferência e emite o comprovativo; o dinheiro é enviado fora da app (M-Pesa, e-Mola ou banco). */
(function () {
  'use strict';
  const URL = 'https://eiqrxtbqrfzxoqanqanv.supabase.co';
  const KEY = 'sb_publishable_C15kRoXZiqTyXW1q9tW0Kg_WJLNjoTV'; // chave pública
  const $root = document.getElementById('root'), $modal = document.getElementById('modal');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' MZN';
  const dt = s => s ? new Date(s).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const dtl = s => { const d = new Date(s); const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} · ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const ic = n => `<span class="ms" aria-hidden="true">${n}</span>`;
  const toast = m => { const t = document.getElementById('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 3200); };

  let sb, me = null, tab = 'resumo';
  const D = { resumo: null, users: [], emp: [], rep: [], hist: [], bro: { itens: [], leituras_total: 0 }, log: [], zonas: [] };
  const F = { tipo: 'todos', q: '' };
  const Q = { local: '', zona: '', sel: null };
  let M = null; // modal: {kind:'repasse'|'recibo', empId, contaId, done, queue, busy, err}

  const TIPO = { mpesa: 'M-Pesa', emola: 'e-Mola', nib: 'NIB Bancário' };
  const APP = { cliente: 'App Cliente', empresa: 'App Recolhedor', superadmin: 'SuperAdmin', visitante: 'App Cliente (sem dados)' };
  const TAGC = { cliente: 'pill', empresa: 'pill ok', superadmin: 'pill warn', visitante: 'pill' };
  const fmtNum = (t, n) => t === 'nib' ? '••• ' + String(n).slice(-4) : String(n).replace(/^(\d{2})(\d{3})(\d{4})$/, '$1 $2 $3');
  const pct = (c, b) => b ? Math.round(c / b * 100) : Math.round(Number((D.resumo || {}).comissao_pct || 0.1) * 100);

  async function rpc(fn, args) { const r = await sb.rpc(fn, args || {}); if (r.error) throw new Error(r.error.message); return r.data; }

  /* ---------- Entrada ---------- */
  function viewLogin(err) {
    $root.innerHTML = `<form class="login" id="lf"><div class="brand"><div class="mark"><img src="marca/simbolo-escuro.png" alt=""></div><b>Recolixo</b><span class="pill">SuperAdmin</span></div>
      <p class="muted">Acesso reservado à equipa Recolixo.</p>
      <label class="f">Email<input name="email" type="email" required autocomplete="username"></label>
      <label class="f">Palavra-passe<input name="password" type="password" required autocomplete="current-password"></label>
      <span class="err">${esc(err || '')}</span><button class="btn pri" type="submit">Entrar</button></form>`;
    document.getElementById('lf').onsubmit = async e => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target).entries());
      const r = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
      if (r.error) return viewLogin('Email ou palavra-passe incorretos');
      start();
    };
  }
  async function start() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session || session.user.is_anonymous) return viewLogin();
    me = session.user;
    let ok = false;
    try { ok = await rpc('is_superadmin'); } catch (e) { ok = false; }
    if (!ok) { await sb.auth.signOut(); return viewLogin('Esta conta não tem acesso de superadmin.'); }
    await loadAll();
  }
  async function loadAll(quiet) {
    if (!quiet) $root.innerHTML = '<main><p class="muted">A carregar…</p></main>';
    try {
      const z = await sb.from('zonas').select('id,nome').order('nome');
      const [r, u, e, rp, h, b, l, oc] = await Promise.all([rpc('admin_resumo'), rpc('admin_utilizadores'), rpc('admin_empresas'), rpc('admin_repasses'), rpc('admin_historico_repasses'), rpc('admin_brochuras'), rpc('admin_registo'), rpc('admin_ocorrencias')]);
      Object.assign(D, { resumo: r, users: u, emp: e, rep: rp, hist: h, bro: b, log: l, oc: oc, zonas: (z.data || []) });
      if (!Q.zona && D.zonas.length) Q.zona = D.zonas[0].id;
    } catch (x) { $root.innerHTML = `<main><p class="err">${esc(x.message)}</p><div><button class="btn" id="rt">Tentar de novo</button></div></main>`; document.getElementById('rt').onclick = () => loadAll(); return; }
    render();
  }

  /* ---------- Estrutura ---------- */
  const TABS = [['resumo', 'Resumo'], ['users', 'Utilizadores'], ['emp', 'Empresas'], ['oc', 'Ocorrências'], ['qr', 'QR Codes'], ['log', 'Registo']];
  function shell(body) {
    const r = D.resumo, demo = r.modo_demo === 'true';
    let cta = '';
    if (tab === 'resumo' && Number(r.a_repassar) > 0) cta = `<button class="btn sec" data-act="repassar-todos">${ic('account_balance')}Transferir Repasses (${money(r.a_repassar)})</button>`;
    if (tab === 'qr') cta = `<button class="btn sec" data-act="qr-gerar">${ic('add_circle')}Gerar Novo QR Code</button>`;
    return `<header class="top"><div class="in"><div class="brand"><div class="mark"><img src="marca/simbolo-escuro.png" alt=""></div><b>Recolixo</b><span class="pill" role="status">SuperAdmin</span></div>
      <div class="right">${demo ? `<span class="pill warn" role="status">${ic('science')} Modo Demonstração</span>` : ''}<span class="muted">${esc(me.email)}</span>
      <button class="btn sm" data-act="atualizar">${ic('refresh')}Atualizar</button><button class="btn sm" data-act="sair" aria-label="Terminar sessão">${ic('logout')}</button></div></div>
      <div class="in t"><div class="tabs" role="tablist" aria-label="Secções SuperAdmin">${TABS.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${t}${k === 'oc' && Number((D.oc || {}).retidas) > 0 ? ` <span class="pill warn">${Number(D.oc.retidas)}</span>` : ''}</button>`).join('')}</div>${cta}</div></header>
      <main>${body}</main>`;
  }

  /* ---------- Resumo ---------- */
  function vResumo() {
    const r = D.resumo, stat = (l, v, cls) => `<div class="stat"><span>${l}</span><b class="${cls || ''}">${v}</b></div>`;
    const rows = D.rep.map(e => `<tr><td><div class="cn">${esc(e.nome)}</div><div class="sub">${esc(e.zonas || '—')}</div></td><td class="mono">${e.clientes}</td><td class="mono">${money(e.bruto)}</td><td class="mono blu">${money(e.comissao)}</td><td class="mono grn" style="font-size:14px;font-weight:600">${money(e.repasse)}</td>
      <td class="n">${Number(e.repasse) > 0 ? `<button class="btn pri sm" data-act="repassar" data-e="${e.id}">${ic('send')}Transferir</button>` : '<span class="pill">Em dia</span>'}</td></tr>`).join('');
    const hist = D.hist.slice(0, 8).map(h => `<tr class="click" data-act="ver-recibo" data-ref="${esc(h.ref)}"><td class="mono">${esc(h.ref)}</td><td>${esc(h.empresa)}</td><td class="mono grn">${money(h.valor)}</td><td class="mono">${dt(h.criado_em)}</td><td>${h.demo ? '<span class="pill warn">Demonstração</span>' : '<span class="pill ok">Registado</span>'}</td><td class="n">${ic('chevron_right')}</td></tr>`).join('');
    const p = pct(r.comissao, r.bruto);
    return `<div class="kpis">
      <div class="card kpi"><div class="lbl"><span>Total cobrado no App</span>${ic('payments')}</div><div class="big">${money(r.bruto)}<small class="grn">${r.faturas_pagas} faturas pagas</small></div></div>
      <div class="card kpi"><div class="lbl"><span>Comissão Recolixo (${p}%)</span>${ic('percent')}</div><div class="big blu">${money(r.comissao)}<small class="muted">Receita plataforma</small></div></div>
      <div class="card kpi hl"><div class="lbl"><span>A repassar às empresas</span>${ic('account_balance')}</div><div class="big grn">${money(r.a_repassar)}<small class="muted">${money(r.repassado)} já repassado</small></div></div></div>
      <div class="g2"><div class="card"><h2>Operação &amp; Subscrições</h2><div class="stats">${stat('Empresas ativas', r.empresas_ativas + ' / ' + r.empresas)}${stat('Subscrições ativas', r.subscricoes_ativas)}${stat('Faturas pagas', r.faturas_pagas, 'grn')}${stat('Faturas pendentes', r.faturas_pendentes, 'org')}</div></div>
      <div class="card"><h2>Contas &amp; Utilizadores</h2><div class="stats">${stat('Clientes', r.clientes)}${stat('Visitantes', r.visitantes)}${stat('Contas de empresa', r.contas_empresa)}${stat('SuperAdmins', r.superadmins, 'blu')}${stat('Contas suspensas', r.suspensos, Number(r.suspensos) ? 'org' : '')}</div></div></div>
      <div class="tbl"><div class="hd"><div><h2 style="font:600 20px/26px Plus Jakarta Sans,sans-serif;margin:0">Repasses por empresa de recolha</h2><p>Valor líquido (${100 - p}%) após deduzir a comissão Recolixo (${p}%). Só entram faturas pagas ainda não repassadas.</p></div></div>
        <div class="scroll"><table><thead><tr><th>Empresa</th><th>Clientes</th><th>Cobrado</th><th>Comissão (${p}%)</th><th>A repassar</th><th class="n">Ação</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">Sem empresas</td></tr>'}</tbody></table></div></div>
      <div class="tbl"><div class="hd"><h2>Comprovativos recentes</h2><span class="muted">${D.hist.length} repasses registados</span></div>
        <div class="scroll"><table><thead><tr><th>Referência</th><th>Empresa</th><th>Valor</th><th>Data</th><th>Estado</th><th></th></tr></thead><tbody>${hist || '<tr><td colspan="6" class="muted">Ainda sem repasses registados</td></tr>'}</tbody></table></div></div>
      ${r.modo_demo === 'true' ? '<p class="muted">Os pagamentos dos clientes ainda são simulados: os valores acima não correspondem a dinheiro real.</p>' : ''}`;
  }

  /* ---------- Utilizadores ---------- */
  function vUsers() {
    const q = F.q.toLowerCase();
    const list = D.users.filter(u => (F.tipo === 'todos' || u.tipo === F.tipo) && (!q || [u.nome, u.email, u.telefone, u.telefone_auth, u.empresa].some(x => String(x || '').toLowerCase().includes(q))));
    const rows = list.map(u => {
      const self = me && u.id === me.id, acts = [];
      if (u.tipo !== 'superadmin') acts.push(`<button class="btn sm ${u.suspenso ? '' : 'danger'}" data-act="susp" data-id="${u.id}" data-v="${!u.suspenso}">${u.suspenso ? 'Reativar' : 'Suspender'}</button>`);
      if (!u.anonimo && u.tipo !== 'superadmin') acts.push(`<button class="btn sm" data-act="sa" data-id="${u.id}" data-v="true">Dar superadmin</button>`);
      if (u.tipo === 'superadmin' && !self) acts.push(`<button class="btn sm danger" data-act="sa" data-id="${u.id}" data-v="false">Retirar superadmin</button>`);
      return `<tr><td><div class="cn" style="font-size:15px">${esc(u.nome || u.email || 'Sem nome')}</div><div class="sub">${esc(u.email || '')}${u.anonimo ? ' · sessão demo' : ''}</div></td>
        <td><span class="${TAGC[u.tipo]}">${esc(APP[u.tipo])}</span>${u.suspenso ? ' <span class="pill bad">Suspenso</span>' : ''}</td>
        <td>${esc(u.telefone || u.telefone_auth || '—')}</td><td>${esc(u.empresa || (u.subscrito ? 'Cliente com subscrição' : '—'))}</td>
        <td class="mono">${dt(u.ultimo_login)}</td><td class="mono">${dt(u.criado_em)}</td><td><div class="row">${acts.join('') || '—'}</div></td></tr>`;
    }).join('');
    return `<div class="tbl"><div class="bar"><input id="uq" placeholder="Procurar nome, email, telefone…" value="${esc(F.q)}">
      <select id="ut">${[['todos', 'Todos'], ['cliente', 'Clientes'], ['empresa', 'Recolhedores'], ['visitante', 'Visitantes'], ['superadmin', 'Superadmins']].map(([v, t]) => `<option value="${v}" ${F.tipo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="hd" style="border-bottom:0;padding-bottom:0"><span class="muted">${list.length} de ${D.users.length} contas</span></div>
      <div class="scroll"><table style="min-width:900px"><thead><tr><th>Utilizador</th><th>App</th><th>Telefone</th><th>Empresa / estado</th><th>Último acesso</th><th>Criado</th><th>Ações</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">Sem resultados</td></tr>'}</tbody></table></div></div>`;
  }

  /* ---------- Empresas ---------- */
  function vEmp() {
    const rows = D.emp.map(e => `<tr><td style="min-width:200px"><div class="cn">${esc(e.nome)}</div><div class="sub">${esc(e.periodo || '')} · ${money(e.preco)} · ★ ${esc(e.avaliacao)}</div><form class="row" data-form="comissao" data-e="${e.id}" style="margin:6px 0"><label class="sub" for="cm${e.id}">Comissão (%)</label><input id="cm${e.id}" name="pct" type="number" min="0" max="50" step="0.1" inputmode="decimal" value="${e.taxa == null ? '' : Math.round(Number(e.taxa) * 1000) / 10}" placeholder="${Math.round(Number(D.resumo.comissao_pct) * 1000) / 10} (padrão)" style="padding:6px 10px;width:110px"><button class="btn sm" type="submit">Guardar</button></form><div class="sub">Zonas: ${esc((e.zonas || []).join(', ') || '—')}</div>
      <div class="sub">${e.clientes} clientes · cobrado ${money(e.bruto)}</div></td>
      <td>${e.ativa ? '<span class="pill ok">Ativa</span>' : '<span class="pill bad">Suspensa</span>'}<div style="margin-top:8px"><button class="btn sm ${e.ativa ? 'danger' : 'pri'}" data-act="emp-ativa" data-e="${e.id}" data-v="${!e.ativa}">${e.ativa ? 'Suspender' : 'Ativar'}</button></div></td>
      <td style="min-width:230px">${(e.membros || []).map(m => `<div class="row" style="margin-bottom:4px"><span>${esc(m.email)} · ${m.papel === 'motorista' ? 'Motorista' : 'Gestor'}</span><button class="btn sm danger" data-act="rm-membro" data-id="${m.user_id}" data-e="${e.id}">Remover</button></div>`).join('') || '<span class="muted">Sem contas de acesso</span>'}
        <form class="row" data-form="assoc" data-e="${e.id}" style="margin-top:8px"><input type="email" name="email" placeholder="email da conta" required style="padding:8px 12px;width:170px"><select name="papel" aria-label="Função" style="padding:8px 12px"><option value="gestor">Gestor</option><option value="motorista">Motorista</option></select><button class="btn sm" type="submit">Associar</button></form></td>
      <td style="min-width:260px">${(e.contas || []).map(c => `<div class="row" style="margin-bottom:4px"><b>${TIPO[c.tipo]}</b><span class="mono">${esc(fmtNum(c.tipo, c.numero))}</span>${c.banco ? `<span class="muted">${esc(c.banco)}</span>` : ''}<button class="btn sm danger" data-act="rm-conta" data-id="${c.id}">Remover</button></div>`).join('') || '<span class="org">Sem conta de destino: não é possível repassar</span>'}
        <form class="row" data-form="conta" data-e="${e.id}" style="margin-top:8px"><select name="tipo" style="padding:8px 10px"><option value="mpesa">M-Pesa</option><option value="emola">e-Mola</option><option value="nib">NIB</option></select><input name="numero" placeholder="Número" required style="padding:8px 12px;width:120px"><input name="banco" placeholder="Banco (NIB)" style="padding:8px 12px;width:110px"><button class="btn sm" type="submit">Adicionar</button></form></td></tr>`).join('');
    return `<div class="tbl"><div class="hd"><div><h2>Empresas de recolha</h2><p>Uma empresa suspensa deixa de aparecer aos clientes. As contas de destino são usadas nos repasses.</p></div></div>
      <div class="scroll"><table style="min-width:1000px"><thead><tr><th>Empresa</th><th>Estado</th><th>Contas de acesso (App Recolhedor)</th><th>Contas de destino do repasse</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  /* ---------- QR Codes ---------- */
  const baseUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  const qrLink = (zona, codigo) => baseUrl() + 'cliente.html?zona=' + encodeURIComponent(zona) + (codigo ? '&b=' + encodeURIComponent(codigo) : '');
  function qrSvg(text) {
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), m = 2; let p = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c + m} ${r + m}h1v1h-1z`;
    return `<svg viewBox="0 0 ${n + m * 2} ${n + m * 2}" shape-rendering="crispEdges" role="img" aria-label="Código QR Recolixo"><rect width="100%" height="100%" fill="#fff"/><path d="${p}" fill="#006B2C"/></svg>`;
  }
  function current() { // brochura em pré-visualização
    const it = Q.sel ? D.bro.itens.find(b => b.codigo === Q.sel) : null;
    if (it) return { local: it.local, zona_id: it.zona_id, zona: it.zona, codigo: it.codigo, saved: true };
    const z = D.zonas.find(x => x.id === Q.zona) || {};
    return { local: Q.local || 'Condomínio em Maputo', zona_id: Q.zona, zona: z.nome || '', codigo: null, saved: false };
  }
  function paper(c) {
    const url = qrLink(c.zona_id, c.codigo);
    return `<div class="paper"><div class="logo"><img src="marca/simbolo.png" alt=""><img src="marca/nome.png" alt="Recolixo"></div><div><h2>${esc(c.local)}</h2><span class="z">${esc(c.zona)} · Maputo</span></div>
      <div class="qr">${qrSvg(url)}</div><p>Aponte a câmara, marque a sua localização e escolha a empresa de recolha da sua zona em MZN.</p><span class="url">${esc(url)}</span></div>`;
  }
  function vQR() {
    const c = current(), it = D.bro.itens;
    const rows = it.map(b => `<tr class="click ${Q.sel === b.codigo ? 'sel' : ''}" data-act="qr-sel" data-c="${esc(b.codigo)}"><td><div class="cn" style="font-size:15px">${esc(b.local)}</div><div class="sub mono">${esc(b.codigo)}</div></td><td class="muted">${esc(b.zona)}</td><td class="mono">${b.leituras}</td><td class="n cn grn">${b.subscricoes}</td></tr>`).join('');
    return `<div class="split"><section style="display:flex;flex-direction:column;gap:24px">
      <div class="card"><h1>Criar Brochura com QR Code</h1><p class="muted" style="margin:4px 0 0">Gere um código rastreável para entregar em condomínios, empresas ou bairros de Maputo.</p>
        <div class="form"><label class="f">Nome do Condomínio / Bairro<input id="qr-local" value="${esc(Q.local)}" placeholder="Condomínio Polana Plaza" maxlength="80"></label>
        <label class="f">Zona em Maputo<select id="qr-zona">${D.zonas.map(z => `<option value="${esc(z.id)}" ${Q.zona === z.id ? 'selected' : ''}>${esc(z.nome)}</option>`).join('')}</select></label></div></div>
      <div class="tbl"><div class="hd"><h2>Brochuras distribuídas</h2><span class="pill ok">${D.bro.leituras_total} leituras totais</span></div>
        <div class="scroll"><table><thead><tr><th>Local</th><th>Zona</th><th>Leituras</th><th class="n">Subscrições</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="muted">Ainda sem brochuras. Preencha o formulário e carregue em "Gerar Novo QR Code".</td></tr>'}</tbody></table></div></div></section>
      <aside class="card" style="display:flex;flex-direction:column;gap:16px"><div class="row" style="justify-content:space-between"><b>Pré-visualização da Brochura</b><span class="mono blu">A5 · Impressão</span></div>
        ${paper(c)}
        ${c.saved ? '' : '<p class="muted" style="margin:0">Pré-visualização sem código de rastreio. Carregue em "Gerar Novo QR Code" para guardar e contar leituras.</p>'}
        <button class="btn pri" data-act="qr-print">${ic('print')}Preparar Brochura para Impressão</button></aside></div>`;
  }

  /* ---------- Ocorrências e retenções ---------- */
  const MOT = { camiao_nao_passou: 'Camião não passou', incompleta: 'Recolha incompleta', atraso: 'Atraso superior a 4 horas' };
  function vOc() {
    const o = D.oc || { itens: [], retidas: 0, total_retido: 0 }, abertas = o.itens.filter(i => i.estado === 'retido' || i.estado === 'regularizado'), fechadas = o.itens.filter(i => i.estado !== 'retido' && i.estado !== 'regularizado');
    const card = i => `<div class="card" style="display:flex;flex-direction:column;gap:12px">
      <div class="row" style="justify-content:space-between"><b class="mono">${esc(i.ref)}${i.zona ? ' · ' + esc(i.zona) : ''}</b><span class="pill ${i.estado === 'retido' || i.estado === 'regularizado' ? 'warn' : i.estado === 'reembolsado' ? 'bad' : 'ok'}">${{ retido: i.prazo_excedido ? 'Prazo excedido' : 'Retido', regularizado: 'Regularizada pela empresa', libertado: 'Libertado', reembolsado: 'Reembolsado', registado: 'Só registo' }[i.estado]}</span></div>
      <div>${esc(i.cliente)} → <b>${esc(i.empresa)}</b></div>
      <div><span class="muted">Motivo:</span> ${esc(MOT[i.motivo] || i.motivo)} <span class="muted">(${dt(i.criada_em)})</span></div>
      ${i.detalhe ? `<div class="muted" style="font-style:italic">“${esc(i.detalhe)}”</div>` : ''}
      <div class="mono">${money(i.valor_retido)} ${i.estado === 'retido' || i.estado === 'regularizado' ? 'retidos' : ''}</div>
      ${i.estado === 'retido' ? `<div class="muted">Prazo da empresa: ${dt(i.prazo_ate)}</div>` : ''}
      ${i.estado === 'retido' || i.estado === 'regularizado' ? `<div class="row" style="gap:8px"><button class="btn danger" data-act="oc-res" data-id="${i.ord}" data-a="reembolsar">Reembolsar</button><button class="btn pri" data-act="oc-res" data-id="${i.ord}" data-a="libertar">Libertar repasse</button></div>` : ''}</div>`;
    return `<div class="row" style="justify-content:space-between;margin-bottom:16px"><h2 style="margin:0">Ocorrências e retenções</h2><div class="muted">Total retido: <b class="mono">${money(o.total_retido)}</b></div></div>
      <div style="display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">${abertas.map(card).join('') || '<p class="muted">Sem retenções ativas.</p>'}</div>
      ${fechadas.length ? `<h3 style="margin:28px 0 12px">Resolvidas e registadas</h3><div style="display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">${fechadas.map(card).join('')}</div>` : ''}
      <p class="muted" style="margin-top:20px">“Reembolsar” marca a fatura como reembolsada e retira-a dos repasses; a devolução do dinheiro ao cliente é feita fora da app (M-Pesa/e-Mola). “Libertar” devolve a fatura aos repasses do mês.</p>`;
  }

  /* ---------- Registo ---------- */
  function vLog() {
    return `<div class="tbl"><div class="hd"><h2>Registo de ações</h2><span class="muted">Últimas 100</span></div><div class="scroll"><table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Alvo</th><th>Detalhe</th></tr></thead><tbody>${D.log.map(l => `<tr><td class="mono">${dt(l.criado_em)}</td><td>${esc(l.admin || '—')}</td><td>${esc(l.acao)}</td><td class="muted">${esc(l.alvo || '')}</td><td class="muted">${esc(l.detalhe || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Ainda sem ações registadas</td></tr>'}</tbody></table></div></div>`;
  }

  function render() {
    const keep = document.activeElement && document.activeElement.id, pos = document.activeElement && document.activeElement.selectionStart;
    $root.innerHTML = shell({ resumo: vResumo, users: vUsers, emp: vEmp, oc: vOc, qr: vQR, log: vLog }[tab]());
    if (keep) { const el = document.getElementById(keep); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* select */ } } }
    renderModal();
  }

  /* ---------- Modal de repasse e comprovativo ---------- */
  function receipt(r, previa) {
    return `<div class="rcpt" id="rcpt"><div class="top"><span>${ic('verified')} Comprovativo Recolixo</span><span>${previa ? 'Pré-visualização' : '#' + esc(r.ref)}</span></div>
      <div><div class="l">Valor transferido</div><div class="amt">${money(r.valor)}</div><div style="color:#444653">Para ${esc(r.empresa)}</div></div>
      <dl><dt>Destino</dt><dd>${esc(TIPO[r.conta_tipo] || '')} ${esc(r.conta_mask || '')}</dd><dt>Cobrado aos clientes</dt><dd>${money(r.bruto)}</dd><dt>Comissão retida</dt><dd>${money(r.comissao)} (${pct(r.comissao, r.bruto)}%)</dd>
      <dt>Data e hora</dt><dd>${previa ? '—' : dtl(r.criado_em)}</dd><dt>Autorizado por</dt><dd>${esc(r.autorizado || me.email.split('@')[0])}</dd></dl>
      ${r.demo ? '<div class="demo">DEMONSTRAÇÃO · sem dinheiro real</div>' : ''}
      <button class="btn" data-act="partilhar" ${previa ? 'disabled' : ''}>${ic('share')}Partilhar Comprovativo</button></div>`;
  }
  function renderModal() {
    if (!M) { $modal.innerHTML = ''; return; }
    if (M.kind === 'recibo') {
      $modal.innerHTML = `<div class="scrim"><div class="dlg one" role="dialog" aria-modal="true" aria-label="Comprovativo" data-stop="1">${receipt(M.done)}<div class="row" style="justify-content:flex-end"><button class="btn" data-act="fechar">Fechar</button></div></div></div>`; return;
    }
    const e = D.rep.find(x => x.id === M.empId); if (!e) { M = null; $modal.innerHTML = ''; return; }
    const contas = e.contas || [], c = contas.find(x => x.id === M.contaId) || null;
    const left = M.done ? `<header><span class="step">Passo 2 · Repasse registado</span><h1>${esc(e.nome)}</h1></header>
        <div class="note">${ic('check_circle')}<span>Repasse registado com a referência <b>${esc(M.done.ref)}</b>. Envie agora o dinheiro para a conta indicada e partilhe o comprovativo com a empresa.</span></div>
        <div class="row" style="justify-content:flex-end;margin-top:auto">${M.queue.length ? `<button class="btn sec" data-act="repasse-seguinte">${ic('arrow_forward')}Seguinte (${M.queue.length})</button>` : ''}<button class="btn" data-act="fechar">Fechar</button></div>`
      : `<header style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start"><div><span class="step">Passo 1 · Confirmar Repasse${M.total > 1 ? ` (${M.total - M.queue.length} de ${M.total})` : ''}</span><h1>Transferir para ${esc(e.nome)}</h1></div><button class="btn sm" data-act="fechar" aria-label="Fechar">${ic('close')}</button></header>
        <div class="calc"><div><span class="muted">Total cobrado aos clientes (${e.clientes})</span><span class="mono">${money(e.bruto)}</span></div><div><span class="muted">Comissão Recolixo (${pct(e.comissao, e.bruto)}%)</span><span class="mono blu">- ${money(e.comissao)}</span></div><div class="tot"><span>Valor líquido a transferir</span><b>${money(e.repasse)}</b></div></div>
        <div><b>Escolher conta de destino</b>${contas.length ? `<div class="accs" style="margin-top:8px">${contas.map(a => `<button class="acc" data-act="conta" data-id="${a.id}" aria-pressed="${M.contaId === a.id}"><b>${TIPO[a.tipo]}</b><span class="mono muted">${esc(fmtNum(a.tipo, a.numero))}</span>${a.banco ? `<span class="muted">${esc(a.banco)}</span>` : ''}</button>`).join('')}</div>
          <div class="sub" style="margin-top:8px">${c ? 'Selecionado: ' + TIPO[c.tipo] + ' · ' + esc(fmtNum(c.tipo, c.numero)) : 'Escolha uma conta'}</div>` : `<p class="org" style="margin:8px 0 0">Esta empresa ainda não tem conta de destino. Adicione-a no separador Empresas.</p>`}</div>
        <div class="note">${ic('info')}<span>Isto regista o repasse e emite o comprovativo. O envio do dinheiro faz-se fora da app (M-Pesa, e-Mola ou banco).</span></div>
        <span class="err">${esc(M.err || '')}</span>
        <div class="row" style="justify-content:flex-end"><button class="btn" data-act="fechar">Cancelar</button><button class="btn sec" data-act="confirmar" ${!c || M.busy ? 'disabled' : ''}>${ic('account_balance')}${M.busy ? 'A registar…' : 'Confirmar Transferência'}</button></div>`;
    const right = M.done ? receipt(M.done) : receipt({ valor: e.repasse, empresa: e.nome, bruto: e.bruto, comissao: e.comissao, conta_tipo: c ? c.tipo : '', conta_mask: c ? fmtNum(c.tipo, c.numero) : '—', demo: D.resumo.modo_demo === 'true' }, true);
    $modal.innerHTML = `<div class="scrim"><div class="dlg" role="dialog" aria-modal="true" aria-label="Transferência e comprovativo"><section class="left">${left}</section>${right}</div></div>`;
  }
  function abrirRepasse(id, queue, total) {
    const e = D.rep.find(x => x.id === id);
    M = { kind: 'repasse', empId: id, contaId: e && e.contas && e.contas[0] ? e.contas[0].id : null, done: null, queue: queue || [], total: total || 1, busy: false, err: '' };
    renderModal();
  }
  function fila() { return D.rep.filter(e => Number(e.repasse) > 0 && (e.contas || []).length).map(e => e.id); }

  /* ---------- Ações ---------- */
  async function act(fn, args, msg, confirmMsg) {
    if (confirmMsg && !confirm(confirmMsg)) return;
    try { await rpc(fn, args); toast(msg); await loadAll(true); } catch (x) { toast('Erro: ' + x.message); }
  }
  async function partilhar() {
    const r = M && (M.done); if (!r) return;
    const txt = `Comprovativo Recolixo #${r.ref}\nValor transferido: ${money(r.valor)}\nPara: ${r.empresa}\nDestino: ${TIPO[r.conta_tipo]} ${r.conta_mask}\nComissão retida: ${money(r.comissao)} (${pct(r.comissao, r.bruto)}%)\nData: ${dtl(r.criado_em)}${r.demo ? '\n(DEMONSTRAÇÃO · sem dinheiro real)' : ''}`;
    try { if (navigator.share) { await navigator.share({ title: 'Comprovativo Recolixo', text: txt }); return; } } catch (e) { return; }
    try { await navigator.clipboard.writeText(txt); toast('Comprovativo copiado'); } catch (e) { toast('Não foi possível copiar'); }
  }
  function imprimir() {
    document.getElementById('printarea').innerHTML = paper(current());
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done); window.print(); setTimeout(done, 1500);
  }
  async function gerarQR() {
    const local = (Q.local || '').trim(); if (local.length < 2) return toast('Indique o nome do condomínio ou bairro');
    try { const r = await rpc('admin_criar_brochura', { p_local: local, p_zona: Q.zona }); Q.sel = r.codigo; toast('QR Code criado'); await loadAll(true); } catch (x) { toast('Erro: ' + x.message); }
  }

  const A = {
    atualizar: () => loadAll(true),
    sair: () => sb.auth.signOut().then(() => { me = null; viewLogin(); }),
    susp: t => act('admin_set_suspenso', { p_user: t.dataset.id, p_suspenso: t.dataset.v === 'true' }, t.dataset.v === 'true' ? 'Utilizador suspenso' : 'Utilizador reativado', t.dataset.v === 'true' ? 'Suspender esta conta? Deixa de poder pagar ou subscrever.' : null),
    sa: t => act('admin_set_superadmin', { p_user: t.dataset.id, p_on: t.dataset.v === 'true' }, 'Permissões atualizadas', t.dataset.v === 'true' ? 'Dar acesso total de superadmin a esta conta?' : 'Retirar o acesso de superadmin?'),
    'oc-res': t => act('admin_resolver_ocorrencia', { p_id: Number(t.dataset.id), p_acao: t.dataset.a }, t.dataset.a === 'libertar' ? 'Repasse libertado' : 'Fatura reembolsada', t.dataset.a === 'libertar' ? 'Libertar o repasse à empresa?' : 'Reembolsar o cliente? A fatura sai dos repasses; a devolução do dinheiro é feita fora da app.'),
    'emp-ativa': t => act('admin_set_empresa_ativa', { p_empresa: Number(t.dataset.e), p_ativa: t.dataset.v === 'true' }, 'Empresa atualizada', t.dataset.v === 'false' ? 'Suspender a empresa? Deixa de aparecer aos clientes.' : null),
    'rm-membro': t => act('admin_remover_membro', { p_user: t.dataset.id, p_empresa: Number(t.dataset.e) }, 'Conta removida da empresa', 'Remover esta conta da empresa?'),
    'rm-conta': t => act('admin_remover_conta', { p_conta: Number(t.dataset.id) }, 'Conta de destino removida', 'Remover esta conta de destino?'),
    repassar: t => abrirRepasse(Number(t.dataset.e)),
    'repassar-todos': () => { const q = fila(); if (!q.length) return toast('Nenhuma empresa com valor a repassar e conta de destino'); const sem = D.rep.filter(e => Number(e.repasse) > 0 && !(e.contas || []).length).length; if (sem) toast(sem + ' empresa(s) sem conta de destino foram ignoradas'); abrirRepasse(q[0], q.slice(1), q.length); },
    'repasse-seguinte': () => { const [n, ...rest] = M.queue; abrirRepasse(n, rest, M.total); },
    conta: t => { M.contaId = Number(t.dataset.id); renderModal(); },
    confirmar: async () => {
      if (!M || M.busy || !M.contaId) return; M.busy = true; M.err = ''; renderModal();
      try { const r = await rpc('admin_registar_repasse', { p_empresa: M.empId, p_conta: M.contaId }); M.done = r; M.busy = false; toast('Repasse registado'); await loadAll(true); }
      catch (x) { M.busy = false; M.err = x.message; renderModal(); }
    },
    'ver-recibo': async t => { const h = D.hist.find(x => x.ref === t.dataset.ref); if (!h) return; M = { kind: 'recibo', done: { ref: h.ref, empresa: h.empresa, valor: h.valor, bruto: h.bruto, comissao: h.comissao, conta_tipo: h.conta_tipo, conta_mask: h.conta_mask, demo: h.demo, criado_em: h.criado_em, autorizado: h.autorizado } }; renderModal(); },
    partilhar,
    fechar: () => { M = null; renderModal(); },
    'qr-gerar': gerarQR, 'qr-print': imprimir,
    'qr-sel': t => { Q.sel = Q.sel === t.dataset.c ? null : t.dataset.c; render(); }
  };

  document.addEventListener('click', e => {
    if (e.target.classList && e.target.classList.contains('scrim')) { M = null; renderModal(); return; }
    const t = e.target.closest('[data-tab],[data-act]'); if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
    if (A[t.dataset.act]) A[t.dataset.act](t);
  });
  document.addEventListener('submit', e => {
    const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault();
    const d = new FormData(f), id = Number(f.dataset.e);
    if (f.dataset.form === 'assoc') act('admin_associar_empresa', { p_email: d.get('email'), p_empresa: id, p_papel: d.get('papel') || 'gestor' }, 'Conta associada à empresa');
    if (f.dataset.form === 'comissao') {
      const v = String(d.get('pct')).trim().replace(',', '.'), n = v === '' ? null : Number(v);
      if (n !== null && (!isFinite(n) || n < 0 || n > 50)) { toast('A comissão deve estar entre 0% e 50%'); return; }
      act('admin_set_comissao', { p_empresa: id, p_pct: n === null ? null : n / 100 }, n === null ? 'Comissão da empresa: padrão' : 'Comissão atualizada', 'Aplicar esta comissão? As faturas ainda por pagar passam a usar a nova taxa; as já pagas não mudam.');
    }
    if (f.dataset.form === 'conta') act('admin_adicionar_conta', { p_empresa: id, p_tipo: d.get('tipo'), p_numero: d.get('numero'), p_banco: d.get('banco') || null }, 'Conta de destino adicionada');
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'uq') { F.q = e.target.value; render(); }
    if (e.target.id === 'qr-local') { Q.local = e.target.value; Q.sel = null; render(); }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'ut') { F.tipo = e.target.value; render(); }
    if (e.target.id === 'qr-zona') { Q.zona = e.target.value; Q.sel = null; render(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && M) { M = null; renderModal(); } });

  if (!window.supabase) { $root.innerHTML = '<main><p class="err">Não foi possível carregar o Supabase. Verifique a ligação à internet.</p></main>'; return; }
  if (!window.qrcode) { toast('A biblioteca de QR não carregou; o separador QR Codes não vai funcionar.'); }
  sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  start();
})();
