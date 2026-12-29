/* Recolixo — ordem das paragens (problema do caixeiro-viajante, caminho aberto).
   Até 12 paragens: solução exata (programação dinâmica). Acima disso: vizinho mais próximo + 2-opt.
   Distâncias em linha reta; a navegação por estrada é feita pelo mapa do telefone. */
(function (g) {
  const R = 6371, rad = x => x * Math.PI / 180;
  function km(a, b) {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function total(p, order, start) {
    let s = 0, prev = start;
    order.forEach(i => { if (prev) s += km(prev, p[i]); prev = p[i]; });
    return s;
  }
  function exact(p, start) {
    const n = p.length, full = (1 << n) - 1;
    const cost = Array.from({ length: full + 1 }, () => new Array(n).fill(Infinity));
    const back = Array.from({ length: full + 1 }, () => new Array(n).fill(-1));
    for (let i = 0; i < n; i++) cost[1 << i][i] = start ? km(start, p[i]) : 0;
    for (let m = 1; m <= full; m++) for (let i = 0; i < n; i++) {
      if (cost[m][i] === Infinity) continue;
      for (let j = 0; j < n; j++) {
        if (m & (1 << j)) continue;
        const c = cost[m][i] + km(p[i], p[j]), nm = m | (1 << j);
        if (c < cost[nm][j]) { cost[nm][j] = c; back[nm][j] = i; }
      }
    }
    let i = cost[full].indexOf(Math.min(...cost[full])), m = full;
    const order = [];
    while (i >= 0) { order.unshift(i); const prev = back[m][i]; m &= ~(1 << i); i = prev; }
    return order;
  }
  function approx(p, start) {
    const left = p.map((_, i) => i), order = [];
    let cur = start || p[0];
    while (left.length) {
      let k = 0;
      left.forEach((i, x) => { if (km(cur, p[i]) < km(cur, p[left[k]])) k = x; });
      cur = p[left[k]]; order.push(left.splice(k, 1)[0]);
    }
    for (let better = true, pass = 0; better && pass < 30; pass++) {
      better = false;
      for (let a = 0; a < order.length - 1; a++) for (let b = a + 1; b < order.length; b++) {
        const t = order.slice(0, a).concat(order.slice(a, b + 1).reverse(), order.slice(b + 1));
        if (total(p, t, start) < total(p, order, start) - 1e-9) { order.splice(0, order.length, ...t); better = true; }
      }
    }
    return order;
  }
  /* pontos: [[lat,lng],…]; inicio: [lat,lng] ou null. Devolve { ordem, km } */
  function otimizar(pontos, inicio) {
    if (!pontos.length) return { ordem: [], km: 0 };
    const ordem = pontos.length <= 12 ? exact(pontos, inicio) : approx(pontos, inicio);
    return { ordem, km: total(pontos, ordem, inicio) };
  }
  g.Rota = { km, otimizar };
  if (typeof module !== 'undefined') module.exports = g.Rota;
})(typeof window !== 'undefined' ? window : globalThis);
