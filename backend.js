/* Recolixo — ligação ao Supabase. Se falhar (sem rede, sem config), a app continua em modo local de demonstração. */
const Backend = (function () {
  'use strict';
  const URL = 'https://eiqrxtbqrfzxoqanqanv.supabase.co';
  const KEY = 'sb_publishable_C15kRoXZiqTyXW1q9tW0Kg_WJLNjoTV'; // chave pública (segura no cliente; a proteção está nas políticas RLS)
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const METODO = { mpesa: 'M-Pesa', emola: 'e-Mola' };

  let sb = null, getS = () => ({}), persist = () => {};
  const B = { catalog: false, session: false, user: null, pro: null, error: null, mode: 'ambos' };

  const refLabel = r => { const p = String(r).split('-'); return MESES[Number(p[1]) - 1] + ' ' + p[0]; };
  const venceLabel = d => d ? d.slice(8, 10) + ' ' + MESES[Number(d.slice(5, 7)) - 1] : '';
  const nowRef = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

  async function loadCatalog() {
    const [z, e] = await Promise.all([
      sb.from('zonas').select('id,nome,lat,lng').order('nome'),
      sb.from('empresas').select('id,nome,periodo,dias,preco,avaliacao,comissao,empresa_zonas(zona_id)').eq('ativa', true).order('preco')
    ]);
    if (z.error) throw z.error; if (e.error) throw e.error;
    if (!z.data.length || !e.data.length) return; // base vazia: mantém dados locais
    ZONAS.length = 0; z.data.forEach(r => ZONAS.push(r));
    EMPRESAS.length = 0;
    e.data.forEach(r => EMPRESAS.push({ id: r.id, nome: r.nome, periodo: r.periodo, dias: r.dias, preco: r.preco, avaliacao: Number(r.avaliacao), comissao: r.comissao == null ? null : Number(r.comissao), zonas: r.empresa_zonas.map(x => x.zona_id) }));
    B.catalog = true;
  }

  async function ensureSession() {
    let { data: { session } } = await sb.auth.getSession();
    if (!session) {
      const r = await sb.auth.signInAnonymously(); // requer "Anonymous sign-ins" ativo no Supabase Auth
      if (r.error) throw r.error;
      session = r.data.session;
    }
    B.user = session.user; B.session = true;
  }

  function mapFatura(f) {
    return { id: f.id, empresaId: f.empresa_id, ref: refLabel(f.ref), valor: f.valor, comissao: f.comissao, repasse: f.repasse,
      estado: f.estado, metodo: METODO[f.metodo] || '', data: f.pago_em, vence: venceLabel(f.vence), criada: new Date(f.criada_em).getTime() };
  }

  // Cliente: o servidor é a fonte de verdade
  B.hydrate = async function () {
    if (!B.session || (B.user && !B.user.is_anonymous && B.pro)) return;
    const S = getS(), uid = B.user.id;
    const COLS = 'id,nome,telefone,endereco,zona_id,lat,lng,origem,suspenso,brochura,aviso_whatsapp,aviso_sms';
    let p = await sb.from('perfis').select(COLS).eq('id', uid).maybeSingle();
    if (p.error) throw p.error;
    if (!p.data && S.zona) { await B.saveProfile(); p = await sb.from('perfis').select(COLS).eq('id', uid).maybeSingle(); }
    if (p.data) {
      { const c = await sb.rpc('meu_codigo'); S.codigo = c.data || ''; } S.avisoWhats = p.data.aviso_whatsapp !== false; S.avisoSms = p.data.aviso_sms !== false;
      S.nome = p.data.nome; S.telefone = p.data.telefone; S.endereco = p.data.endereco;
      S.zona = p.data.zona_id || S.zona; S.origem = p.data.origem || S.origem;
      if (p.data.lat != null) S.latlng = [p.data.lat, p.data.lng];
    }
    const [s, f, rc, oc, pd] = await Promise.all([
      sb.from('subscricoes').select('empresa_id,desde').eq('cliente_id', uid).eq('estado', 'ativa').maybeSingle(),
      sb.from('faturas').select('*').eq('cliente_id', uid).neq('estado', 'cancelada').order('id'),
      sb.from('recolhas').select('id,criada_em,empresa_id,cliente_confirmou_em,validada_em,validada_por').eq('cliente_id', uid).order('id', { ascending: false }).limit(1),
      sb.from('ocorrencias').select('id,estado,motivo,valor_retido,criada_em,prazo_ate').eq('cliente_id', uid).order('id', { ascending: false }).limit(1),
      sb.from('pedidos_recolha').select('id,criado_em,empresa_id').eq('cliente_id', uid).in('estado', ['enviado', 'aceite']).order('id').limit(1)
    ]);
    if (s.error) throw s.error; if (f.error) throw f.error;
    S.ultimaRecolha = rc.data && rc.data[0] ? { id: rc.data[0].id, em: rc.data[0].criada_em, empresaId: rc.data[0].empresa_id, conf: rc.data[0].cliente_confirmou_em, val: rc.data[0].validada_em } : null;
    S.lixo = pd.data && pd.data[0] ? { em: pd.data[0].criado_em, empresaId: pd.data[0].empresa_id } : null;
    S.ocorrencia = oc.data && oc.data[0] ? oc.data[0] : null;
    S.sub = s.data ? { empresaId: s.data.empresa_id, desde: s.data.desde } : null;
    S.faturas = f.data.map(mapFatura);
    persist();
  };

  B.saveProfile = async function () {
    if (!B.session) return;
    const S = getS();
    const row = { id: B.user.id, nome: S.nome || '', telefone: S.telefone || '', endereco: S.endereco || '', zona_id: S.zona || null,
      lat: S.latlng ? S.latlng[0] : null, lng: S.latlng ? S.latlng[1] : null, origem: S.origem || null, brochura: S.brochura || null, aviso_whatsapp: S.avisoWhats !== false, aviso_sms: S.avisoSms !== false, atualizado_em: new Date().toISOString() };
    const r = await sb.from('perfis').upsert(row);
    if (r.error) throw r.error;
  };

  B.pay = async function (modo, id, metodo, tel) {
    await B.saveProfile();
    const r = modo === 'fatura'
      ? await sb.rpc('pagar_fatura', { p_fatura_id: Number(id), p_metodo: metodo, p_telefone: tel })
      : await sb.rpc('subscrever', { p_empresa_id: Number(id), p_metodo: metodo, p_telefone: tel });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };

  B.pedido = async function (empresaId, nota) {
    const r = await sb.from('pedidos_recolha').insert({ cliente_id: B.user.id, empresa_id: empresaId, nota });
    if (r.error) throw r.error;
  };
  B.cancelarPedido = async function () {
    const r = await sb.rpc('cliente_cancelar_pedido');
    if (r.error) throw new Error(r.error.message);
  };
  B.avaliar = async function (empresaId, estrelas) {
    const r = await sb.from('avaliacoes').insert({ cliente_id: B.user.id, empresa_id: empresaId, estrelas });
    if (r.error) throw r.error;
  };
  B.confirmarMinhaRecolha = async function (id) {
    const r = await sb.rpc('cliente_confirmar_recolha', { p_id: id });
    if (r.error) throw new Error(r.error.message);
  };
  B.reportarFalha = async function (motivo, detalhe) {
    const r = await sb.rpc('reportar_falha', { p_motivo: motivo, p_detalhe: detalhe || null });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  B.qr = async function (zona, brochura) { if (sb) { await sb.from('qr_leituras').insert({ zona_id: zona, brochura: brochura || null }); } };

  // Empresa de recolha
  B.loadPro = async function () {
    B.pro = null;
    if (!B.session || !B.user || B.user.is_anonymous) return;
    const m = await sb.from('empresa_membros').select('empresa_id,papel').eq('user_id', B.user.id);
    if (m.error || !m.data.length) return;
    const sp = await sb.from('perfis').select('suspenso').eq('id', B.user.id).maybeSingle();
    if (sp.data && sp.data.suspenso) throw new Error('Conta suspensa; contacte o Recolixo');
    const eid = m.data[0].empresa_id;
    const empresa = EMPRESAS.find(e => e.id === eid) || (await sb.from('empresas').select('*').eq('id', eid).maybeSingle()).data;
    if (!empresa) return;
    const [f, s, v, r, oc, pr] = await Promise.all([
      sb.from('faturas').select('*').eq('empresa_id', eid),
      sb.from('subscricoes').select('cliente_id').eq('empresa_id', eid).eq('estado', 'ativa'), // vazio para motoristas
      sb.from('veiculos').select('*').eq('empresa_id', eid).order('id'),
      sb.from('rotas').select('*').eq('empresa_id', eid).order('id'),
      sb.from('ocorrencias').select('id,cliente_id,motivo,detalhe,prazo_ate,estado').eq('empresa_id', eid).eq('estado', 'retido').order('id', { ascending: false }),
      sb.from('recolhas').select('id,criada_em,foto,foto_tirada_em,validada_por').eq('empresa_id', eid).not('foto', 'is', null).order('id', { ascending: false }).limit(30)
    ]);
    if (f.error) throw f.error; if (s.error) throw s.error;
    // A localização exata só vem do servidor enquanto a paragem está ativa
    const cl = await sb.rpc('empresa_clientes');
    if (cl.error) throw cl.error;
    const hoje = nowRef();
    const paid = f.data.filter(x => x.estado === 'paga');
    const clientes = (cl.data || []).map(c => ({ id: c.id, nome: c.nome, zona: c.zona_id || '', lat: c.lat, lng: c.lng, telefone: c.telefone || '',
      endereco: c.ativo ? (c.endereco || 'Sem morada') : 'Morada visível no dia da recolha', lixo: c.lixo, falha: c.falha, agendado: c.agendado, aguarda: c.aguarda, atrasado: c.atrasado,
      desde: c.desde, nota: c.nota || '', recolhido: c.recolhido, dias: empresa.dias, valor: empresa.preco,
      pago: f.data.some(x => x.cliente_id === c.id && x.estado === 'paga' && x.ref === hoje) }));
    const sum = k => paid.reduce((a, x) => a + x[k], 0);
    B.pro = {
      papel: m.data[0].papel || 'gestor',
      empresa: { id: eid, nome: empresa.nome, dias: empresa.dias, periodo: empresa.periodo, preco: empresa.preco, avaliacao: Number(empresa.avaliacao), comissao: empresa.comissao == null ? null : Number(empresa.comissao) },
      provas: (pr.data || []).map(x => ({ id: x.id, em: x.criada_em, foto: x.foto, tirada: x.foto_tirada_em, validada: x.validada_por })),
      clientes, fin: { bruto: sum('valor'), comissao: sum('comissao'), repasse: sum('repasse'), pagos: paid.length },
      avisos: (oc.data || []).map(x => ({ id: x.id, cliente: clientes.find(c => c.id === x.cliente_id), motivo: x.motivo, prazo: x.prazo_ate })),
      veiculos: (v.data || []).map(x => ({ id: x.id, placa: x.placa, tipo: x.tipo, capacidade: x.capacidade, status: x.estado })),
      rotas: (r.data || []).map(x => ({ id: x.id, nome: x.nome, zonas: x.zonas, dias: x.dias, hora: String(x.hora).slice(0, 5), placa: x.placa, ativa: x.ativa,
        pontos: (Array.isArray(x.pontos) ? x.pontos : []).filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).map(p => [Number(p[0]), Number(p[1])]) }))
    };
  };

  // Motorista / administrador da empresa
  B.verificarCodigo = async function (codigo) {
    const r = await sb.rpc('verificar_codigo', { p_codigo: codigo });
    if (r.error) throw new Error(r.error.message);
    if (r.data && r.data.erro) throw new Error(r.data.erro);
    return r.data;
  };
  B.verFoto = async function (path) {
    const r = await sb.storage.from('provas').createSignedUrl(path, 300);
    if (r.error) throw new Error('Não foi possível abrir a foto');
    return r.data.signedUrl;
  };
  B.confirmarRecolha = async function (codigo, blob, dataFoto) {
    let path = null;
    if (blob) {
      path = B.pro.empresa.id + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg';
      const up = await sb.storage.from('provas').upload(path, blob, { contentType: 'image/jpeg' });
      if (up.error) throw new Error('Não foi possível enviar a foto: ' + up.error.message);
    }
    const r = await sb.rpc('confirmar_recolha', { p_codigo: codigo, p_foto: path, p_foto_data: dataFoto ? dataFoto.toISOString() : null });
    if (r.error) throw new Error(r.error.message);
    if (r.data && r.data.erro) throw new Error(r.data.erro);
    return r.data;
  };

  B.proLogin = async function (email, password) {
    const r = await sb.auth.signInWithPassword({ email, password });
    if (r.error) throw new Error('Email ou palavra-passe incorretos');
    B.user = r.data.user;
    await B.loadPro();
    if (!B.pro) { await B.proLogout(); throw new Error('Esta conta não está associada a nenhuma empresa de recolha'); }
  };
  B.proLogout = async function () {
    B.pro = null;
    await sb.auth.signOut();
    B.session = false; B.user = null;
    if (B.mode === 'ambos') { try { await ensureSession(); await B.hydrate(); } catch (e) { /* offline */ } }
  };

  // Cliente: login por telemóvel + código SMS (requer um fornecedor de SMS configurado no Supabase Auth > Phone)
  const e164 = tel => '+258' + String(tel).replace(/\D/g, '');
  B.smsSend = async function (tel) {
    const r = await sb.auth.signInWithOtp({ phone: e164(tel) });
    if (r.error) throw new Error(r.error.message);
  };
  B.smsVerify = async function (tel, code) {
    const r = await sb.auth.verifyOtp({ phone: e164(tel), token: String(code).trim(), type: 'sms' });
    if (r.error) throw new Error('Código incorreto ou expirado');
    B.user = r.data.user; B.session = true;
    await B.hydrate();
  };
  B.skipSms = async function () { await ensureSession(); await B.hydrate(); }; // modo de demonstração (sessão anónima)
  B.cliLogout = async function () { await sb.auth.signOut(); B.session = false; B.user = null; };
  B.addVeiculo = async function (v) {
    const r = await sb.from('veiculos').insert({ empresa_id: B.pro.empresa.id, placa: v.placa, tipo: v.tipo, capacidade: v.capacidade });
    if (r.error) throw r.error; await B.loadPro();
  };
  B.addRota = async function (v) {
    const r = await sb.from('rotas').insert({ empresa_id: B.pro.empresa.id, nome: v.nome, zonas: v.zonas, dias: v.dias, hora: v.hora, placa: v.placa || null, pontos: v.pontos || [] }).select('id').single();
    if (r.error) throw r.error; await B.loadPro(); return r.data.id;
  };
  B.pontosRota = async function (id, pontos) {
    const r = await sb.from('rotas').update({ pontos }).eq('id', id).eq('empresa_id', B.pro.empresa.id).select('id').single();
    if (r.error) throw r.error; await B.loadPro();
  };

  B.init = async function (stateGetter, save, mode) {
    getS = stateGetter; persist = save; B.mode = mode || 'ambos';
    try {
      if (!window.supabase) throw new Error('supabase-js não carregou');
      sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
      await loadCatalog();
      try {
        if (B.mode === 'ambos') { await ensureSession(); await B.hydrate(); await B.loadPro(); }
        else { // apps separadas: só reutiliza uma sessão já existente; o login é feito no ecrã de entrada
          const { data: { session } } = await sb.auth.getSession();
          // SMS obrigatório: as sessões anónimas antigas deixam de valer na app do cliente
          if (session && B.mode === 'cliente' && CONFIG.smsObrigatorio && session.user.is_anonymous) await sb.auth.signOut();
          else if (session) {
            B.user = session.user; B.session = true;
            if (B.mode === 'recolhedor') { if (B.user.is_anonymous) { await sb.auth.signOut(); B.session = false; B.user = null; } else await B.loadPro(); }
            else await B.hydrate();
          }
        }
      }
      catch (e) { B.error = e; } // catálogo online, mas sem sessão (ex.: logins anónimos desativados)
      return true;
    } catch (e) { B.error = e; return false; }
  };
  B.ready = () => !!sb;
  return B;
})();
