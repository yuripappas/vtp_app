/**
 * VTP — fin-import.js — Financeiro › Importar lançamentos (CSV/TSV/XLSX)
 * Feito para trazer o histórico do Cardápio Web, mas aceita qualquer planilha:
 * as colunas são reconhecidas pelo nome e o usuário confere o mapeamento.
 * Regras (as mesmas do original): valor negativo = despesa, positivo = receita;
 * categoria, centro, forma e conta que não existirem são criados; data de
 * pagamento preenchida = já baixado. Fornecedor/funcionário casa com o
 * cadastro do app (fonte única); os que faltarem podem ser cadastrados.
 * Cada linha ganha uma referência (hash), então reimportar não duplica.
 */

const _FIN_IMP_CAMPOS = [
  ['descricao',   'Descrição *',            /^descri|^hist[oó]rico|^nome do lan/i],
  ['valor',       'Valor *',                /^valor( base| do lan| original)?$|^valor\b(?!.*total)/i],
  ['valor_total', 'Valor total',            /valor total|valor pago|valor final/i],
  ['tipo',        'Tipo (despesa/receita)', /^tipo$|^tipo de lan|natureza|^despesa\/receita/i],
  ['conta',       'Conta *',                /^conta( financeira| banc)?$|^banco$/i],
  ['vencimento',  'Vencimento *',           /venc|^data$|data de vencimento/i],
  ['competencia', 'Competência',            /compet/i],
  ['pago_em',     'Data de pagamento',      /pagamento$|pago em|data de pag|data de receb|recebido em|data da baixa|quita/i],
  ['categoria',   'Categoria *',            /^categoria/i],
  ['centro',      'Centro de custo',        /centro/i],
  ['favorecido',  'Fornecedor / cliente',   /fornecedor|favorecido|cliente|benefici|contato/i],
  ['forma',       'Forma de pagamento',     /forma/i],
  ['juros',       'Juros',                  /^juros/i],
  ['multa',       'Multa',                  /^multa/i],
  ['desconto',    'Desconto',               /^desconto/i],
  ['taxas',       'Taxas',                  /^taxa/i],
  ['obs',         'Observações',            /observ|^obs|nota/i],
];
const _FIN_FOLHA = /sal[aá]rio|folha|fgts|inss|vale.?transporte|complemento salarial|f[eé]rias|13[ºo°]|rescis|pr[oó].?labore|4\.9\.|4\.0\.05/i;

const _finImp = { linhas: [], cols: [], map: {}, arquivo: '', semFolha: true, criarForn: true, preparado: null, relatorio: null };

function finImportarAbrir() {
  _finImp.linhas = []; _finImp.cols = []; _finImp.map = {}; _finImp.relatorio = null; _finImp.preparado = null;
  finModal('finImpModal', 'Importação de lançamentos', `
    <div class="d-alert d-alert-soft fin-xs fin-imp-regras">
      <div>
        <b>Regras de importação</b>
        <ul>
          <li>Arquivo CSV, TSV ou planilha (XLSX). Até 3.000 linhas por lote; arquivos maiores são enviados em partes.</li>
          <li>Valor negativo (ex.: -100,00) = <b>despesa</b>; sem sinal = <b>receita</b>. Se houver coluna "Tipo", ela vale.</li>
          <li>Categoria, centro de custo, forma de pagamento e conta que não existirem são <b>criados</b>. Categoria com código (3.01.03.) se pendura no pai (3.01.).</li>
          <li>Com <b>data de pagamento</b>, o lançamento entra como pago.</li>
          <li>Fornecedor é procurado no cadastro do app; os que não existirem podem ser cadastrados.</li>
          <li>Reimportar o mesmo arquivo não duplica (cada linha tem uma referência).</li>
        </ul>
      </div>
    </div>
    <label class="fin-imp-drop" id="fiDrop">
      ${lc('upload', 28)}
      <span><b>Selecione o arquivo</b> ou arraste e solte</span>
      <input type="file" id="fiArquivo" accept=".csv,.tsv,.txt,.xlsx,.xls" hidden onchange="_finImpLer(this.files[0])">
    </label>
    <div id="fiEtapa"></div>`,
    `<button class="d-btn" onclick="finFecharModal('finImpModal')">Cancelar</button>
     <button class="d-btn d-btn-primary" id="fiBtn" disabled onclick="finAcao(this,_finImpProximo)">Continuar</button>`, 860);
  const drop = document.getElementById('fiDrop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('fin-drop-on'); };
  drop.ondragleave = () => drop.classList.remove('fin-drop-on');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('fin-drop-on'); _finImpLer(e.dataTransfer.files[0]); };
}

async function _finImpLer(file) {
  if (!file) return;
  if (typeof XLSX === 'undefined') { toast('Biblioteca de planilha não carregou', 'err'); return; }
  try {
    // CSV/TSV: lido como texto puro (raw) — senão a biblioteca interpreta "1.317,85" e
    // "01/11/2026" no padrão americano. Valores e datas são convertidos aqui (pt-BR).
    // XLSX já traz número e data tipados.
    const texto = /\.(csv|tsv|txt)$/i.test(file.name);
    const wb = texto
      ? XLSX.read((await file.text()).replace(/^﻿/, ''), { type: 'string', raw: true })
      : XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const linhas = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
    if (!linhas.length) throw new Error('Arquivo sem linhas');
    _finImp.linhas = linhas;
    _finImp.cols = Object.keys(linhas[0]);
    _finImp.arquivo = file.name;
    _finImp.map = {};
    _FIN_IMP_CAMPOS.forEach(([k, , re]) => {
      const c = _finImp.cols.find(c => re.test(String(c).trim()) && !Object.values(_finImp.map).includes(c));
      if (c) _finImp.map[k] = c;
    });
    _finImpMapa();
  } catch (e) { toast('Não consegui ler o arquivo: ' + finEsc(e.message), 'err'); }
}

function _finImpMapa() {
  document.getElementById('fiDrop').hidden = true;
  const ex = _finImp.linhas.slice(0, 3);
  document.getElementById('fiEtapa').innerHTML = `
    <div class="fin-imp-arq">${lc('file-text', 16)} <b>${finEsc(_finImp.arquivo)}</b> · ${_finImp.linhas.length} linhas
      <button class="d-btn d-btn-ghost d-btn-xs" onclick="finImportarAbrir()">Trocar arquivo</button></div>
    <p class="fin-mudo fin-xs">Confira de qual coluna do arquivo vem cada campo (reconhecido pelo nome; ajuste se precisar).</p>
    <div class="fin-imp-mapa">
      ${_FIN_IMP_CAMPOS.map(([k, rot]) => `<label class="fin-campo"><span>${rot}</span>
        <select class="d-select d-select-sm" onchange="_finImp.map['${k}']=this.value||undefined;if(!this.value)delete _finImp.map['${k}']">
          <option value="">— não importar —</option>
          ${_finImp.cols.map(c => `<option${_finImp.map[k] === c ? ' selected' : ''}>${finEsc(c)}</option>`).join('')}
        </select>
        <small class="fin-mudo">${_finImp.map[k] ? finEsc(ex.map(r => _finImpTxt(r[_finImp.map[k]])).filter(Boolean).slice(0, 2).join(' · ')) : ''}</small>
      </label>`).join('')}
    </div>
    <div class="fin-toggles fin-mt">
      <label class="fin-chk"><input type="checkbox" class="d-toggle d-toggle-sm" ${_finImp.semFolha ? 'checked' : ''} onchange="_finImp.semFolha=this.checked">
        Deixar a folha de pagamento de fora (salários, FGTS, INSS, VT…) até o login novo entrar <small class="fin-mudo">— baixa um arquivo separado com essas linhas</small></label>
      <label class="fin-chk"><input type="checkbox" class="d-toggle d-toggle-sm" ${_finImp.criarForn ? 'checked' : ''} onchange="_finImp.criarForn=this.checked">
        Cadastrar fornecedores que não existem no app</label>
    </div>`;
  const btn = document.getElementById('fiBtn'); btn.disabled = false; btn.textContent = 'Simular importação';
  _finImp.etapa = 'mapa';
}

const _finImpTxt = v => v instanceof Date ? finIso(v) : String(v ?? '').trim();

// "dd/mm/aaaa", "aaaa-mm-dd", Date, serial do Excel → 'aaaa-mm-dd'
function _finImpData(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return finIso(new Date(v.getTime() + 12 * 3600e3));
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5) + 12 * 3600e3); return d.toISOString().slice(0, 10); }
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m) { const a = m[3].length === 2 ? '20' + m[3] : m[3]; return `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

async function _finImpHash(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}

// Monta as linhas no formato da RPC; separa a folha
async function _finImpPreparar() {
  const M = _finImp.map;
  for (const k of ['descricao', 'valor', 'conta', 'vencimento', 'categoria']) if (!M[k] && !(k === 'valor' && M.valor_total)) throw new Error(`Escolha a coluna de "${_FIN_IMP_CAMPOS.find(c => c[0] === k)[1]}"`);
  const vistos = {}, linhas = [], folha = [], semFav = new Map(), erros = [];
  for (let i = 0; i < _finImp.linhas.length; i++) {
    const r = _finImp.linhas[i];
    const g = k => M[k] ? r[M[k]] : '';
    const vb = finNum(g('valor') !== '' ? g('valor') : g('valor_total'));
    let tipo = vb < 0 ? 'despesa' : 'receita';
    const tt = _finNorm(g('tipo'));
    if (/despesa|saida|pagar|debito/.test(tt)) tipo = 'despesa';
    else if (/receita|entrada|receber|credito/.test(tt)) tipo = 'receita';
    const cat = _finImpTxt(g('categoria')).split(/\s*[,|;]\s*(?=\d|[A-ZÁÉÍÓÚ])/)[0];  // várias categorias → primeira (rateio não vem no export)
    const favNome = _finImpTxt(g('favorecido'));
    const base = {
      tipo, descricao: _finImpTxt(g('descricao')), valor: Math.abs(vb), conta: _finImpTxt(g('conta')),
      vencimento: _finImpData(g('vencimento')), competencia: _finImpData(g('competencia')), pago_em: _finImpData(g('pago_em')),
      categoria: cat, centro: _finImpTxt(g('centro')).split(/\s*,\s*/)[0] || null, forma: _finImpTxt(g('forma')) || null,
      juros: Math.abs(finNum(g('juros'))), multa: Math.abs(finNum(g('multa'))), desconto: Math.abs(finNum(g('desconto'))),
      taxas: Math.abs(finNum(g('taxas'))), obs: _finImpTxt(g('obs')) || null,
    };
    if (!base.descricao && !base.valor) continue;  // linha vazia
    const chave = [base.tipo, base.descricao, base.valor, base.conta, base.vencimento, base.categoria, favNome].join('|');
    vistos[chave] = (vistos[chave] || 0) + 1;
    base.ref = await _finImpHash(chave + '#' + vistos[chave]);
    let favAchado = null;
    if (favNome) {
      favAchado = finAcharFavorecido(favNome);
      if (favAchado) Object.assign(base, { favorecido_tipo: favAchado.tipo, favorecido_id: favAchado.id, favorecido_nome: favAchado.nome });
      else { base.favorecido_nome = favNome; base._favNovo = true; }
    }
    const ehFolha = _finImp.semFolha && (base.favorecido_tipo === 'funcionario' || _FIN_FOLHA.test(base.categoria) || _FIN_FOLHA.test(base.descricao));
    // só vira fornecedor novo quem está numa despesa que vai mesmo ser importada (folha separada não cria cadastro)
    if (base._favNovo && !ehFolha && base.tipo === 'despesa') semFav.set(_finNorm(favNome), favNome);
    (ehFolha ? folha : linhas).push({ ...base, _linha: i + 2, _orig: r });
  }
  return { linhas, folha, semFav: [...semFav.values()], erros };
}

async function _finImpRpc(linhas, simular) {
  const total = { linhas: 0, ok: 0, duplicadas: 0, erros: [], novos: { contas: [], categorias: [], centros: [], formas: [] } };
  for (let i = 0; i < linhas.length; i += 2000) {
    const lote = linhas.slice(i, i + 2000);
    const r = await finRpc('fin_lancamentos_importar', { p_linhas: lote.map(({ _linha, _orig, _favNovo, ...x }) => x), p_simular: simular });
    total.linhas += r.linhas; total.ok += r.ok; total.duplicadas += r.duplicadas;
    (r.erros || []).forEach(e => total.erros.push({ linha: lote[e.linha - 1]?._linha, erro: e.erro, descricao: lote[e.linha - 1]?.descricao }));
    Object.keys(total.novos).forEach(k => (r.novos?.[k] || []).forEach(n => !total.novos[k].includes(n) && total.novos[k].push(n)));
  }
  return total;
}

async function _finImpProximo() {
  if (_finImp.etapa === 'mapa') {
    const prep = await _finImpPreparar();
    _finImp.preparado = prep;
    const r = await _finImpRpc(prep.linhas, true);
    _finImp.relatorio = r;
    _finImpRelatorio(r, prep);
    return;
  }
  if (_finImp.etapa === 'simulado') {
    const prep = _finImp.preparado;
    if (_finImp.criarForn && prep.semFav.length) {
      prep.semFav.forEach(n => {
        const f = finAcharFavorecido(n) || finCriarFornecedor(n);
        if (f) prep.linhas.filter(l => l._favNovo && _finNorm(l.favorecido_nome) === _finNorm(n))
          .forEach(l => Object.assign(l, { favorecido_tipo: f.tipo, favorecido_id: f.id, favorecido_nome: f.nome, _favNovo: false }));
      });
    }
    prep.linhas.filter(l => l._favNovo).forEach(l => { l.favorecido_tipo = 'outro'; });
    const r = await _finImpRpc(prep.linhas, false);
    if (prep.folha.length) _finImpBaixarFolha(prep.folha);
    finFecharModal('finImpModal');
    finModal('finImpFim', 'Importação concluída', `
      <p><b>${r.ok}</b> lançamentos importados${r.duplicadas ? `, <b>${r.duplicadas}</b> já existiam (ignorados)` : ''}${r.erros.length ? `, <b class="fin-neg">${r.erros.length}</b> com erro` : ''}.</p>
      ${prep.folha.length ? `<p>${prep.folha.length} linhas de folha foram separadas no arquivo <b>folha-para-importar.csv</b> (baixado agora).</p>` : ''}
      ${r.erros.length ? _finImpErros(r.erros) : ''}
      <p class="fin-mudo fin-xs">Confira o saldo de cada conta em Configurações › Contas e ajuste o saldo inicial para bater com o Cardápio Web.</p>`);
    await finCarregarConfig(true);
    if (_fin.aba === 'lancamentos') _finLancCarregar();
  }
}

function _finImpErros(erros) {
  return `<div class="fin-imp-erros"><table class="d-table d-table-xs"><thead><tr><th>Linha</th><th>Descrição</th><th>Erro</th></tr></thead>
    <tbody>${erros.slice(0, 50).map(e => `<tr><td>${e.linha ?? ''}</td><td>${finEsc(e.descricao || '')}</td><td class="fin-neg">${finEsc(e.erro)}</td></tr>`).join('')}</tbody></table>
    ${erros.length > 50 ? `<div class="fin-mudo fin-xs">e mais ${erros.length - 50}…</div>` : ''}</div>`;
}

function _finImpRelatorio(r, prep) {
  const n = r.novos;
  const lista = (rot, arr) => arr.length ? `<div class="fin-imp-novos"><b>${rot} (${arr.length}):</b> ${arr.slice(0, 40).map(finEsc).join(' · ')}${arr.length > 40 ? ' …' : ''}</div>` : '';
  const desp = prep.linhas.filter(l => l.tipo === 'despesa'), rec = prep.linhas.filter(l => l.tipo === 'receita');
  const pagos = prep.linhas.filter(l => l.pago_em).length;
  const datas = prep.linhas.map(l => l.vencimento).filter(Boolean).sort();
  document.getElementById('fiEtapa').innerHTML = `
    <div class="fin-imp-resumo">
      <div class="fin-chip fin-chip-total"><span>Prontas para importar</span><b>${r.ok}</b></div>
      <div class="fin-chip"><span>Já importadas antes</span><b>${r.duplicadas}</b></div>
      <div class="fin-chip ${r.erros.length ? 'fin-chip-neg' : ''}"><span>Com erro</span><b>${r.erros.length}</b></div>
      ${prep.folha.length ? `<div class="fin-chip fin-chip-warn"><span>Folha (fica de fora)</span><b>${prep.folha.length}</b></div>` : ''}
    </div>
    <p class="fin-xs">${desp.length} despesas (${finMoeda(desp.reduce((s, l) => s + l.valor, 0))}) · ${rec.length} receitas (${finMoeda(rec.reduce((s, l) => s + l.valor, 0))}) · ${pagos} já pagas/recebidas
      ${datas.length ? ` · de ${finBr(datas[0])} a ${finBr(datas[datas.length - 1])}` : ''}</p>
    ${n.contas.length || n.categorias.length || n.centros.length || n.formas.length || prep.semFav.length ? `<div class="fin-imp-bloco"><b>Cadastros que serão criados</b>
      ${lista('Contas', n.contas)}${lista('Categorias', n.categorias)}${lista('Centros de custo', n.centros)}${lista('Formas de pagamento', n.formas)}
      ${lista(_finImp.criarForn ? 'Fornecedores (no cadastro do app)' : 'Fornecedores não encontrados (entram só com o nome)', prep.semFav)}
      ${n.contas.length ? '<div class="fin-warn fin-xs">Contas novas entram com saldo inicial zero. Se o nome deveria casar com uma conta existente, cancele e cadastre/renomeie a conta antes.</div>' : ''}
    </div>` : ''}
    ${r.erros.length ? `<div class="fin-imp-bloco"><b>Linhas com erro (não serão importadas)</b>${_finImpErros(r.erros)}</div>` : ''}
    <button class="d-btn d-btn-ghost d-btn-xs fin-mt" onclick="_finImpMapa()">${lc('chevron-left', 13)} Voltar ao mapeamento</button>`;
  const btn = document.getElementById('fiBtn');
  btn.textContent = `Importar ${r.ok} lançamentos`; btn.disabled = r.ok === 0;
  _finImp.etapa = 'simulado';
}

function _finImpBaixarFolha(folha) {
  const ws = XLSX.utils.json_to_sheet(folha.map(l => l._orig));
  const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'folha-para-importar.csv';
  document.body.appendChild(a); a.click(); a.remove();
}
