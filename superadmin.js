/* Recolixo SuperAdmin — controlo de todos os utilizadores das duas apps.
   Toda a autorização está no servidor (funções admin_* só respondem a superadmins); esta página só apresenta e chama essas funções. */
(function () {
  'use strict';
  const URL = 'https://eiqrxtbqrfzxoqanqanv.supabase.co';
  const KEY = 'sb_publishable_C15kRoXZiqTyXW1q9tW0Kg_WJLNjoTV'; // chave pública
  const root = document.getElementById('root');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' MZN';
  const dt = s => s ? new Date(s).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const toast = m => { const t = document.getElementById('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', 2800); };

  let sb, me = null, tab = 'resumo';
  const D = { resumo: null, users: [], emp: [], log: [] };
  const F = { tipo: 'todos', q: '' };

  const APP = { cliente: 'App Cliente', empresa: 'App Recolhedor', superadmin: 'SuperAdmin', visitante: 'App Cliente (sem dados)' };
  const TAGC = { cliente: 'c', empresa: 'e', superadmin: 'a', visitante: '' };

  async function rpc(fn, args) { const r = await sb.rpc(fn, args || {}); if (r.error) throw new Error(r.error.message); return r.data; }

  function viewLogin(err) {
    root.innerHTML = `<form class="login" id="lf"><h1>Recolixo SuperAdmin</h1><p class="muted">Acesso reservado à equipa Recolixo.</p>
      <input name="email" type="email" placeholder="Email" required autocomplete="username"><input name="password" type="password" placeholder="Palavra-passe" required autocomplete="current-password">
      <span class="err">${esc(err || '')}</span><button class="b p" type="submit">Entrar</button></form>`;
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

  async function loadAll() {
    root.innerHTML = '<p class="muted">A carregar…</p>';
    try {
      const [r, u, e, l] = await Promise.all([rpc('admin_resumo'), rpc('admin_utilizadores'), rpc('admin_empresas'), rpc('admin_registo')]);
      D.resumo = r; D.users = u; D.emp = e; D.log = l;
    } catch (x) { root.innerHTML = `<p class="err">${esc(x.message)}</p><button class="b" id="rt">Tentar de novo</button>`; document.getElementById('rt').onclick = loadAll; return; }
    render();
  }

  const TABS = [['resumo', 'Resumo'], ['users', 'Utilizadores'], ['emp', 'Empresas'], ['log', 'Registo']];
  function shell(body) {
    return `<header class="top"><div class="logo">Recolixo <small>SuperAdmin</small></div><div class="row2"><span class="muted">${esc(me.email)}</span><button class="b s" id="rf">Atualizar</button><button class="b s" id="out">Sair</button></div></header>
      <nav class="tabs2" role="tablist">${TABS.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${t}</button>`).join('')}</nav>${body}`;
  }

  function vResumo() {
    const r = D.resumo, k = (l, v) => `<div class="k"><span>${l}</span><b>${v}</b></div>`;
    return `<div class="grid">${k('Clientes (com perfil)', r.clientes)}${k('Visitantes sem dados', r.visitantes)}${k('Contas de empresa', r.contas_empresa)}${k('Superadmins', r.superadmins)}${k('Contas suspensas', r.suspensos)}</div>
      <div class="grid">${k('Empresas ativas', r.empresas_ativas + ' / ' + r.empresas)}${k('Subscrições ativas', r.subscricoes_ativas)}${k('Faturas pagas', r.faturas_pagas)}${k('Faturas pendentes', r.faturas_pendentes)}</div>
      <div class="grid">${k('Total cobrado', money(r.bruto))}${k('Comissão Recolixo', money(r.comissao))}${k('A repassar às empresas', money(r.repasse))}${k('Comissão configurada', Math.round(Number(r.comissao_pct) * 100) + '%')}</div>
      ${r.modo_demo === 'true' ? '<p class="muted">Atenção: os pagamentos ainda estão em modo de demonstração (simulados). Os valores acima não correspondem a dinheiro real.</p>' : ''}`;
  }

  function vUsers() {
    const q = F.q.toLowerCase();
    const list = D.users.filter(u => (F.tipo === 'todos' || u.tipo === F.tipo) && (!q || [u.nome, u.email, u.telefone, u.telefone_auth, u.empresa].some(x => String(x || '').toLowerCase().includes(q))));
    const rows = list.map(u => {
      const self = me && u.id === me.id;
      const acts = [];
      if (u.tipo !== 'superadmin') acts.push(`<button class="b s ${u.suspenso ? '' : 'd'}" data-susp="${u.id}" data-v="${!u.suspenso}">${u.suspenso ? 'Reativar' : 'Suspender'}</button>`);
      if (!u.anonimo && u.tipo !== 'superadmin') acts.push(`<button class="b s" data-sa="${u.id}" data-v="true">Dar superadmin</button>`);
      if (u.tipo === 'superadmin' && !self) acts.push(`<button class="b s d" data-sa="${u.id}" data-v="false">Retirar superadmin</button>`);
      return `<tr><td><b>${esc(u.nome || u.email || 'Sem nome')}</b><div class="muted">${esc(u.email || '')}${u.anonimo ? ' · sessão demo' : ''}</div></td>
        <td><span class="tag ${TAGC[u.tipo]}">${esc(APP[u.tipo])}</span>${u.suspenso ? ' <span class="tag x">Suspenso</span>' : ''}</td>
        <td>${esc(u.telefone || u.telefone_auth || '—')}</td><td>${esc(u.empresa || (u.subscrito ? 'Cliente com subscrição' : '—'))}</td>
        <td class="n">${dt(u.ultimo_login)}</td><td class="n">${dt(u.criado_em)}</td><td><div class="row2">${acts.join('') || '—'}</div></td></tr>`;
    }).join('');
    return `<div class="bar"><input id="uq" placeholder="Procurar nome, email, telefone…" value="${esc(F.q)}" style="flex:1;min-width:200px">
      <select id="ut">${[['todos', 'Todos'], ['cliente', 'Clientes'], ['empresa', 'Recolhedores'], ['visitante', 'Visitantes'], ['superadmin', 'Superadmins']].map(([v, t]) => `<option value="${v}" ${F.tipo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <p class="muted">${list.length} de ${D.users.length} contas</p>
      <div class="box"><table><thead><tr><th>Utilizador</th><th>App</th><th>Telefone</th><th>Empresa / estado</th><th class="n">Último acesso</th><th class="n">Criado</th><th>Ações</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">Sem resultados</td></tr>'}</tbody></table></div>`;
  }

  function vEmp() {
    const rows = D.emp.map(e => `<tr><td><b>${esc(e.nome)}</b><div class="muted">${esc(e.periodo || '')} · ${money(e.preco)} · ★ ${esc(e.avaliacao)}</div><div class="muted">Zonas: ${esc((e.zonas || []).join(', ') || '—')}</div></td>
      <td>${e.ativa ? '<span class="tag e">Ativa</span>' : '<span class="tag x">Suspensa</span>'}</td><td class="n">${e.clientes}</td><td class="n">${money(e.bruto)}</td><td class="n">${money(e.comissao)}</td><td class="n">${money(e.repasse)}</td>
      <td>${(e.membros || []).map(m => `<div class="row2"><span>${esc(m.email)}</span><button class="b s d" data-rm="${m.user_id}" data-e="${e.id}">Remover</button></div>`).join('') || '<span class="muted">Sem contas</span>'}
        <form class="row2" data-assoc="${e.id}" style="margin-top:6px"><input type="email" name="email" placeholder="email da conta" required style="width:170px"><button class="b s" type="submit">Associar</button></form></td>
      <td><button class="b s ${e.ativa ? 'd' : 'p'}" data-ea="${e.id}" data-v="${!e.ativa}">${e.ativa ? 'Suspender' : 'Ativar'}</button></td></tr>`).join('');
    return `<div class="box"><table><thead><tr><th>Empresa</th><th>Estado</th><th class="n">Clientes</th><th class="n">Cobrado</th><th class="n">Comissão</th><th class="n">Repasse</th><th>Contas da empresa</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted">Uma empresa suspensa deixa de aparecer aos clientes. A pessoa a associar tem de ter criado antes a conta (email e palavra-passe).</p>`;
  }

  function vLog() {
    return `<div class="box"><table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Alvo</th><th>Detalhe</th></tr></thead><tbody>${D.log.map(l => `<tr><td class="n">${dt(l.criado_em)}</td><td>${esc(l.admin || '—')}</td><td>${esc(l.acao)}</td><td class="muted">${esc(l.alvo || '')}</td><td class="muted">${esc(l.detalhe || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Ainda sem ações registadas</td></tr>'}</tbody></table></div>`;
  }

  function render() {
    const keep = document.activeElement && document.activeElement.id, pos = document.activeElement && document.activeElement.selectionStart;
    root.innerHTML = shell({ resumo: vResumo, users: vUsers, emp: vEmp, log: vLog }[tab]());
    if (keep) { const el = document.getElementById(keep); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* select */ } } }
  }

  async function act(fn, args, msg, confirmMsg) {
    if (confirmMsg && !confirm(confirmMsg)) return;
    try { await rpc(fn, args); toast(msg); await loadAll(); } catch (x) { toast('Erro: ' + x.message); }
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; render(); }
    else if (t.id === 'rf') loadAll();
    else if (t.id === 'out') sb.auth.signOut().then(() => { me = null; viewLogin(); });
    else if (t.dataset.susp) act('admin_set_suspenso', { p_user: t.dataset.susp, p_suspenso: t.dataset.v === 'true' }, t.dataset.v === 'true' ? 'Utilizador suspenso' : 'Utilizador reativado', t.dataset.v === 'true' ? 'Suspender esta conta? Deixa de poder pagar ou subscrever.' : null);
    else if (t.dataset.sa) act('admin_set_superadmin', { p_user: t.dataset.sa, p_on: t.dataset.v === 'true' }, 'Permissões atualizadas', t.dataset.v === 'true' ? 'Dar acesso total de superadmin a esta conta?' : 'Retirar o acesso de superadmin?');
    else if (t.dataset.ea) act('admin_set_empresa_ativa', { p_empresa: Number(t.dataset.ea), p_ativa: t.dataset.v === 'true' }, 'Empresa atualizada', t.dataset.v === 'false' ? 'Suspender a empresa? Deixa de aparecer aos clientes.' : null);
    else if (t.dataset.rm) act('admin_remover_membro', { p_user: t.dataset.rm, p_empresa: Number(t.dataset.e) }, 'Conta removida da empresa', 'Remover esta conta da empresa?');
  });
  root.addEventListener('submit', e => {
    const f = e.target.closest('[data-assoc]'); if (!f) return; e.preventDefault();
    act('admin_associar_empresa', { p_email: new FormData(f).get('email'), p_empresa: Number(f.dataset.assoc) }, 'Conta associada à empresa');
  });
  root.addEventListener('input', e => { if (e.target.id === 'uq') { F.q = e.target.value; render(); } });
  root.addEventListener('change', e => { if (e.target.id === 'ut') { F.tipo = e.target.value; render(); } });

  if (!window.supabase) { root.innerHTML = '<p class="err">Não foi possível carregar o Supabase. Verifique a ligação à internet.</p>'; return; }
  sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  start();
})();
