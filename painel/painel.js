const el = id => document.getElementById(id);

/** Cria um elemento. Textos entram sempre como texto, nunca como HTML. */
function h(nome, atributos, ...filhos) {
    const no = document.createElement(nome);
    Object.entries(atributos || {}).forEach(([chave, valor]) => {
        if (chave.startsWith('ao')) no.addEventListener(chave.slice(2), valor);
        else if (chave === 'cor') no.style.setProperty('--cor', valor);
        else if (chave in no && typeof valor !== 'string') no[chave] = valor;
        else no.setAttribute(chave, valor);
    });
    no.append(...filhos.flat().filter(f => f !== null && f !== undefined && f !== ''));
    return no;
}

const UFS = ('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO').split(' ');
const TIPOS = {
    estadual: 'Conselheiros Estaduais',
    municipal: 'Conselheiros Municipais',
    nenhum: 'Outros'
};
const ANALISE = 'Em análise';
const APROVADA = 'Aprovada';
const NO_MOODLE = 'Cadastrada no Moodle';
const RECUSADA = 'Recusada';
const CORES = {
    [NO_MOODLE]: 'var(--moodle)', [APROVADA]: 'var(--aprovada)', [ANALISE]: 'var(--analise)', [RECUSADA]: 'var(--borda)'
};
/** Partes de cada barra do gráfico. Recusadas não entram. */
const SERIES = [[NO_MOODLE, 'No Moodle'], [APROVADA, 'Aprovadas, aguardando o Moodle'], [ANALISE, 'Em análise']];
const POR_VEZ = 100;

let sessao = lerSessao();
let dados = null;
let aba = 'analise';
let ufAnalise = '';
let situacaoAnalise = ANALISE;
let tipoAnalise = '';
let filtros = { tipo: '', uf: '', busca: '' };
let filtrosHistorico = { de: '', ate: '', decisao: '', por: '' };
let filtrosAcesso = { de: '', ate: '', email: '' };
let tipoGrafico = '';
let mostradas = POR_VEZ;
let ocupado = false;

// ==========================================
// COMUNICAÇÃO COM A API
// ==========================================

// A sessão some ao fechar a aba do navegador.
function lerSessao() {
    try { return sessionStorage.getItem('painel') || ''; } catch (erro) { return ''; }
}

function guardarSessao(chave) {
    sessao = chave;
    try { sessionStorage.setItem('painel', chave); } catch (erro) { /* segue só na memória */ }
}

async function chamarApi(acao, pedido = {}) {
    const corpo = { acao: `painel.${acao}`, sessao, ...pedido };
    let resposta;
    if (window.simularPainel) {
        resposta = await window.simularPainel(corpo);
    } else {
        try {
            // Texto simples evita a verificação prévia (CORS), que o Apps Script não responde.
            const http = await fetch(API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(corpo)
            });
            resposta = await http.json();
        } catch (erro) {
            console.error(erro);
            throw new Error('Não foi possível falar com o sistema. Verifique sua conexão e tente novamente.');
        }
    }
    if (!resposta.sucesso) {
        if (resposta.semSessao) sair(resposta.mensagem);
        throw new Error(resposta.mensagem);
    }
    return resposta;
}

/** Impede dois pedidos ao mesmo tempo. Devolve true se deu certo. */
async function executar(acao, aoFalhar) {
    if (ocupado) return false;
    ocupado = true;
    el('painel').setAttribute('aria-busy', 'true');
    const botoes = [...document.querySelectorAll('button')].filter(b => !b.disabled);
    botoes.forEach(b => { b.disabled = true; });
    try {
        await acao();
        return true;
    } catch (erro) {
        aoFalhar(erro.message);
        return false;
    } finally {
        ocupado = false;
        el('painel').removeAttribute('aria-busy');
        botoes.forEach(b => { b.disabled = false; });
    }
}

/** Envia uma mudança. A API responde com os dados já atualizados. */
async function mudar(acao, pedido, mensagem) {
    const certo = await executar(async () => {
        dados = await chamarApi(acao, pedido);
    }, texto => avisar(texto, true));
    if (!certo) return;
    if (el('janela').open) el('janela').close();
    desenhar();
    avisar(mensagem);
}

let relogioAviso;
function avisar(texto, erro = false) {
    const aviso = el('aviso');
    // Uma janela aberta cobre o resto da página: o aviso precisa ficar dentro dela.
    (el('janela').open ? el('janela') : document.body).append(aviso);
    aviso.textContent = texto;
    aviso.classList.toggle('erro', erro);
    clearTimeout(relogioAviso);
    relogioAviso = setTimeout(() => { aviso.textContent = ''; }, 7000);
}

// ==========================================
// ENTRADA
// ==========================================

function mostrarEntrada(mensagem = '') {
    el('painel').hidden = true;
    el('entrada').hidden = false;
    el('form-email').hidden = false;
    el('form-codigo').hidden = true;
    el('mensagem-entrada').textContent = mensagem;
}

function sair(mensagem) {
    guardarSessao('');
    dados = null;
    if (el('janela').open) el('janela').close();
    el('conteudo').replaceChildren();
    mostrarEntrada(mensagem);
}

const falhaEntrada = texto => { el('mensagem-entrada').textContent = texto; };

el('form-email').addEventListener('submit', evento => {
    evento.preventDefault();
    falhaEntrada('');
    const email = el('email').value.trim().toLowerCase();
    executar(async () => {
        await chamarApi('enviarCodigo', { email });
        el('email-destino').textContent = email;
        el('codigo').value = '';
        el('form-email').hidden = true;
        el('form-codigo').hidden = false;
        el('codigo').focus();
    }, falhaEntrada);
});

el('form-codigo').addEventListener('submit', evento => {
    evento.preventDefault();
    falhaEntrada('');
    executar(async () => {
        const resposta = await chamarApi('entrar', { email: el('email-destino').textContent, codigo: el('codigo').value });
        guardarSessao(resposta.sessao);
        dados = resposta;
        aba = 'analise';
    }, falhaEntrada).then(certo => certo && mostrarPainel());
});

el('codigo').addEventListener('input', () => { el('codigo').value = el('codigo').value.replace(/\D/g, ''); });
el('outro-email').addEventListener('click', () => mostrarEntrada());
el('sair').addEventListener('click', () => {
    if (ocupado) return;
    chamarApi('sair').catch(console.error);
    sair();
});
el('atualizar').addEventListener('click', () => mudar('dados', {}, 'Dados atualizados.'));

function mostrarPainel() {
    el('entrada').hidden = true;
    el('painel').hidden = false;
    desenhar();
}

// ==========================================
// REGRAS
// ==========================================

const administra = () => dados.usuario.perfil === 'admin';
const ocupaVaga = i => i.situacao === APROVADA || i.situacao === NO_MOODLE;

/** Vagas do grupo da inscrição: por UF nos estaduais, no total nos outros tipos. */
function vagasDe(inscricao) {
    const { tipo, uf } = inscricao;
    const grupo = dados.inscricoes.filter(i => i.tipo === tipo && (tipo !== 'estadual' || i.uf === uf));
    const limite = dados.config[tipo];
    const ocupadas = grupo.filter(ocupaVaga).length;
    return { limite, ocupadas, livres: Math.max(0, limite - ocupadas) };
}

/** A equipe libera estaduais acima do limite. Nos outros tipos, só com vaga aberta. A API confere de novo. */
const podeAprovar = i => i.tipo === 'estadual' || vagasDe(i).livres > 0;

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const vinculo = i => i.tipo === 'nenhum' ? i.trabalho : i.conselho;
const local = i => [i.municipio, i.uf].filter(Boolean).join(' / ');
const ordemData = ({ data }) => data.replace(/^(\d\d)\/(\d\d)\/(\d{4})/, '$3-$2-$1');
const semAcento = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ==========================================
// TELAS
// ==========================================

function desenhar() {
    esconderDica();
    el('quem-email').textContent = dados.usuario.email;
    el('quem-perfil').textContent = administra() ? 'Administração' : 'Equipe';
    const pendentes = dados.inscricoes.filter(i => i.situacao === ANALISE).length;
    const abas = [['analise', 'Em análise'], ['lista', 'Usuários Moodle'], ['uf', 'Por UF']];
    if (administra()) abas.push(['historico', 'Histórico de decisões'], ['acessos', 'Histórico de acesso'], ['admin', 'Administração']);
    if (!abas.some(([nome]) => nome === aba)) aba = 'analise';
    el('abas').replaceChildren(...abas.map(([nome, texto]) => {
        const botao = h('button', { type: 'button', aoclick: () => { aba = nome; mostradas = POR_VEZ; desenhar(); el('conteudo').focus(); } },
            texto, nome === 'analise' ? h('span', { class: 'conta' }, String(pendentes)) : null);
        if (nome === aba) botao.setAttribute('aria-current', 'page');
        return botao;
    }));
    el('conteudo').replaceChildren(...{ analise: telaAnalise, lista: telaLista, uf: telaUf, historico: telaHistorico, acessos: telaAcessos, admin: telaAdmin }[aba]());
    // No celular, as UFs ficam em uma linha que desliza: a aba aberta precisa aparecer.
    const aberta = document.querySelector('.ufs [aria-current]');
    if (aberta) aberta.parentNode.scrollLeft = aberta.offsetLeft - aberta.parentNode.offsetLeft - 16;
}

function cabeca(nivel, titulo, texto, acao) {
    return h('div', { class: 'cabeca' }, h('div', {}, h(nivel, {}, titulo), h('p', { class: 'ajuda' }, texto)), acao);
}

/** Cada coluna: [título, função que devolve o conteúdo, classe]. No celular, a linha vira um cartão. */
function tabela(colunas, linhas, classe = 'cartoes') {
    return h('table', { class: classe },
        h('thead', {}, h('tr', {}, colunas.map(([titulo, , tipo]) => h('th', { scope: 'col', class: tipo || '' }, titulo)))),
        h('tbody', {}, linhas.map(linha => h('tr', {}, colunas.map(([titulo, conteudo, tipo], i) => {
            const celula = h('td', { class: tipo || '' }, conteudo(linha));
            if (i && titulo) celula.dataset.titulo = titulo;
            return celula;
        })))));
}

const botaoNome = i => h('button', { type: 'button', class: 'nome', aoclick: () => abrirDetalhes(i) }, i.nome);
/** Nos outros tipos, o nome do conselho já diz o lugar. */
function descreverVinculo(i) {
    const detalhe = [i.funcao, i.tipo === 'nenhum' && i.municipio].filter(Boolean).join(', ');
    return [vinculo(i), detalhe ? h('small', {}, detalhe) : null];
}
const seloSituacao = i => h('span', { class: 'situacao', cor: CORES[i.situacao] }, i.situacao);

function botoesDecisao(i) {
    return h('div', { class: 'acoes' },
        h('button', { type: 'button', class: 'recusar', 'aria-label': `Recusar ${i.nome}`, aoclick: () => abrirRecusa(i) }, 'Recusar'),
        h('button', { type: 'button', class: 'aprovar', 'aria-label': `Aprovar ${i.nome}`, disabled: !podeAprovar(i), aoclick: () => aprovar(i) }, 'Aprovar'));
}

function aprovar(i) {
    mudar('decidir', { protocolo: i.protocolo, situacao: APROVADA }, `Inscrição aprovada: ${i.nome}.`);
}

/** Quem não informou a UF fica em um grupo próprio, sempre no fim. */
const ufDe = i => UFS.includes(i.uf) ? i.uf : 'Sem UF';
const ufsDe = inscricoes => [...UFS, 'Sem UF'].filter(uf => inscricoes.some(i => ufDe(i) === uf));

/** Abas de UF, com a quantidade de cada uma. A chave vazia é a aba com todas as UFs. */
function abasUf(ufs, inscricoes, atual, aoEscolher) {
    return h('nav', { class: 'ufs', 'aria-label': 'UFs' }, ufs.map(uf => {
        const quantas = uf ? inscricoes.filter(i => ufDe(i) === uf).length : inscricoes.length;
        const botao = h('button', {
            type: 'button', 'aria-label': `${uf || 'Todas'}: ${plural(quantas, 'pessoa', 'pessoas')}`,
            aoclick: () => { aoEscolher(uf); mostradas = POR_VEZ; desenhar(); document.querySelector('.ufs [aria-current]').focus(); }
        }, uf || 'Todas', h('span', { class: 'conta' }, String(quantas)));
        if (uf === atual) botao.setAttribute('aria-current', 'true');
        return botao;
    }));
}

/** Situações da ficha. Quem já foi cadastrado no Moodle fica na tela Usuários Moodle. */
const TITULOS = { [ANALISE]: 'Em análise', [APROVADA]: 'Aprovadas', [RECUSADA]: 'Recusadas' };

/** Filtro em botões, com a quantidade de cada opção. Cada opção: [valor, texto, cor]. */
function filtroBotoes(titulo, opcoes, atual, contar, aoEscolher) {
    return h('div', { class: 'opcoes', role: 'group', 'aria-label': titulo }, h('span', { class: 'rotulo' }, titulo), opcoes.map(([valor, texto, cor]) =>
        h('button', {
            type: 'button', 'aria-pressed': String(valor === atual),
            aoclick: () => { aoEscolher(valor); mostradas = POR_VEZ; desenhar(); document.querySelector(`.opcoes[aria-label=${titulo}] [aria-pressed=true]`).focus(); }
        }, cor ? h('span', { class: 'situacao', cor }, texto) : texto, h('span', { class: 'conta' }, String(contar(valor))))));
}

const doTipo = (i, tipo) => !tipo || i.tipo === tipo;

function resumoSituacao(quantas) {
    const mudar = administra() ? 'Para mudar uma decisão, clique no nome.' : 'Clique no nome para ver os dados.';
    const deste = tipoAnalise ? ' deste tipo' : '';
    if (situacaoAnalise === ANALISE) {
        return quantas ? `${plural(quantas, 'inscrição espera', 'inscrições esperam')} uma decisão. Clique no nome para ver os dados.` : `Nenhuma inscrição${deste} espera decisão.`;
    }
    if (!quantas) return `Nenhuma inscrição${deste} ${situacaoAnalise.toLowerCase()}.`;
    return situacaoAnalise === APROVADA
        ? `${plural(quantas, 'inscrição aprovada aguarda', 'inscrições aprovadas aguardam')} o cadastro no Moodle. ${mudar}`
        : `${plural(quantas, 'inscrição recusada', 'inscrições recusadas')}. ${mudar}`;
}

/** Primeiro o tipo e a situação, depois uma aba por UF. */
function telaAnalise() {
    const daSituacao = dados.inscricoes.filter(i => i.situacao === situacaoAnalise && doTipo(i, tipoAnalise))
        .sort((a, b) => ordemData(a).localeCompare(ordemData(b)));
    const ufs = ufsDe(daSituacao);
    // Depois da última decisão de uma UF, a aba dela some e a primeira é aberta.
    if (!ufs.includes(ufAnalise)) ufAnalise = ufs[0];
    const daUf = daSituacao.filter(i => ufDe(i) === ufAnalise);
    // As vagas de municipais e de outros são do país todo, não da UF.
    const nacionais = ['municipal', 'nenhum'].filter(tipo => situacaoAnalise === ANALISE && daUf.some(i => i.tipo === tipo));
    return [
        cabeca('h1', TITULOS[situacaoAnalise], resumoSituacao(daSituacao.length), daSituacao.length
            ? h('button', { type: 'button', aoclick: () => baixarLista('inscricoes', TITULOS[situacaoAnalise], daSituacao) }, `Baixar ${plural(daSituacao.length, 'linha', 'linhas')} em Excel`)
            : null),
        filtroBotoes('Tipo', opcoesTipo, tipoAnalise,
            tipo => dados.inscricoes.filter(i => i.situacao === situacaoAnalise && doTipo(i, tipo)).length, tipo => { tipoAnalise = tipo; }),
        filtroBotoes('Situação', Object.entries(TITULOS).map(([situacao, texto]) => [situacao, texto, CORES[situacao]]), situacaoAnalise,
            situacao => dados.inscricoes.filter(i => i.situacao === situacao && doTipo(i, tipoAnalise)).length, situacao => { situacaoAnalise = situacao; }),
        ufs.length ? abasUf(ufs, daSituacao, ufAnalise, uf => { ufAnalise = uf; }) : null,
        nacionais.length ? h('div', { class: 'nota' }, nacionais.map(tipo => h('p', {}, h('strong', {}, `${TIPOS[tipo]}: `), explicarVagas(tipo)))) : null,
        ...Object.keys(TIPOS).map(tipo => grupoAnalise(tipo, daUf.filter(i => i.tipo === tipo)))
    ].filter(Boolean);
}

function explicarVagas(tipo) {
    const { limite, livres } = vagasDe({ tipo });
    if (livres) return `${plural(livres, 'vaga livre', 'vagas livres')} de ${limite} no país.`;
    const motivo = limite ? `as ${limite} vagas do país já foram ocupadas.` : 'as vagas ainda não foram abertas.';
    return `${motivo} ${administra() ? 'Para aprovar, aumente as vagas em Administração.' : 'Para aprovar, peça a abertura de vagas à administração do curso.'}`;
}

function grupoAnalise(tipo, linhas) {
    if (!linhas.length) return null;
    const { ocupadas, limite } = vagasDe(linhas[0]);
    const pendentes = situacaoAnalise === ANALISE;
    return h('div', { class: 'grupo' },
        h('h2', {}, `${TIPOS[tipo]} (${linhas.length})`),
        pendentes && tipo === 'estadual' ? h('p', { class: 'ajuda' }, `${ocupadas} de ${limite} vagas da UF ocupadas. A aprovação aqui vale mesmo acima do limite.`) : null,
        tabela([
            ['Nome', botaoNome],
            [tipo === 'nenhum' ? 'Local de trabalho' : 'Conselho', descreverVinculo],
            ['Inscrição em', i => i.data.slice(0, 10), 'data'],
            pendentes ? ['', botoesDecisao, 'decisao'] : ['Decidida por', i => [i.decididaPor || '-', h('small', {}, i.decididaEm)], 'decisao']
        ], linhas, 'cartoes analise'));
}

function campoLista(titulo, valor, opcoes, aoMudar) {
    const lista = h('select', { aochange: e => aoMudar(e.target.value) }, opcoes.map(([v, t]) => new Option(t, v)));
    lista.value = valor;
    return h('label', {}, titulo, lista);
}

const opcoesTipo = [['', 'Todos'], ...Object.entries(TIPOS)];

function filtradas() {
    const busca = semAcento(filtros.busca.trim());
    const numeros = busca.replace(/\D/g, '');
    return dados.inscricoes
        .filter(i => i.situacao === NO_MOODLE && doTipo(i, filtros.tipo) && (!filtros.uf || ufDe(i) === filtros.uf) &&
            (!busca || semAcento([i.nome, i.email, i.municipio, i.protocolo].join(' ')).includes(busca) ||
                (numeros.length > 2 && i.cpf.replace(/\D/g, '').includes(numeros))))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function telaLista() {
    const noMoodle = tipo => dados.inscricoes.filter(i => i.situacao === NO_MOODLE && doTipo(i, tipo));
    const usuarios = noMoodle(filtros.tipo);
    const ufs = ['', ...ufsDe(usuarios)];
    if (!ufs.includes(filtros.uf)) filtros.uf = '';
    const resultado = h('div', {});
    const baixar = h('button', { type: 'button', aoclick: () => baixarLista('usuarios-moodle', 'Usuários Moodle', filtradas()) }, 'Baixar em Excel');
    const preencher = () => {
        const linhas = filtradas();
        baixar.disabled = !linhas.length;
        baixar.textContent = `Baixar ${plural(linhas.length, 'linha', 'linhas')} em Excel`;
        resultado.replaceChildren(linhas.length ? tabela([
            ['Nome', i => [botaoNome(i), h('small', {}, i.email)]],
            ['Conselho ou local de trabalho', descreverVinculo],
            ['UF', i => i.uf || '-'],
            ['Tipo', i => TIPOS[i.tipo]]
        ], linhas.slice(0, mostradas)) : h('p', { class: 'vazio' }, 'Nenhum usuário com estes filtros.'));
        if (linhas.length > mostradas) {
            resultado.append(h('button', { type: 'button', class: 'mais', aoclick: () => { mostradas += POR_VEZ; preencher(); } },
                `Mostrar mais (${linhas.length - mostradas})`));
        }
    };
    const filtrar = campo => valor => { filtros[campo] = valor; mostradas = POR_VEZ; preencher(); };
    preencher();
    return [
        cabeca('h1', 'Usuários Moodle', 'Pessoas já cadastradas no Moodle. O arquivo do Excel traz a aba aberta, com os filtros usados.', baixar),
        filtroBotoes('Tipo', opcoesTipo, filtros.tipo, tipo => noMoodle(tipo).length, tipo => { filtros.tipo = tipo; }),
        abasUf(ufs, usuarios, filtros.uf, uf => { filtros.uf = uf; }),
        h('div', { class: 'filtros' },
            h('label', { class: 'larga' }, 'Nome, e-mail, CPF, município ou protocolo',
                h('input', { type: 'search', value: filtros.busca, aoinput: e => filtrar('busca')(e.target.value) }))),
        resultado
    ];
}

/** Totais por UF. Quem não informou a UF aparece em uma linha própria. */
function resumoPorUf() {
    const linhas = [...UFS, 'Sem UF'].map(uf => {
        const linha = { uf, [RECUSADA]: 0, total: 0 };
        SERIES.forEach(([situacao]) => { linha[situacao] = 0; });
        return linha;
    });
    dados.inscricoes.filter(i => !tipoGrafico || i.tipo === tipoGrafico).forEach(i => {
        const linha = linhas.find(l => l.uf === i.uf) || linhas[linhas.length - 1];
        linha[i.situacao]++;
        if (i.situacao !== RECUSADA) linha.total++;
    });
    return linhas.filter(l => l.uf !== 'Sem UF' || l.total || l[RECUSADA]);
}

function telaUf() {
    const linhas = resumoPorUf();
    const total = linhas.reduce((soma, l) => soma + l.total, 0);
    const comGente = linhas.filter(l => l.total && l.uf !== 'Sem UF').length;
    const colunas = [
        ['UF', l => l.uf],
        ...SERIES.map(([situacao, texto]) => [texto, l => String(l[situacao]), 'numero']),
        ['Total', l => h('strong', {}, String(l.total)), 'numero'],
        ['Recusadas', l => String(l[RECUSADA]), 'numero']
    ];
    if (tipoGrafico === 'estadual') {
        colunas.push(['Vagas livres', l => l.uf === 'Sem UF' ? '-' : String(vagasDe({ tipo: 'estadual', uf: l.uf }).livres), 'numero']);
    }
    return [
        cabeca('h1', 'Usuários por UF', `${plural(total, 'pessoa', 'pessoas')} em ${plural(comGente, 'UF', 'UFs')}. As recusadas não entram no gráfico.`,
            h('button', { type: 'button', aoclick: baixarResumo }, 'Baixar resumo em Excel')),
        h('div', { class: 'filtros' }, campoLista('Tipo', tipoGrafico, opcoesTipo, valor => { tipoGrafico = valor; desenhar(); })),
        grafico(linhas),
        h('section', { class: 'bloco' }, h('h2', {}, 'Os mesmos números em tabela'),
            h('div', { class: 'larga-demais' }, tabela(colunas, linhas, '')))
    ];
}

function grafico(linhas) {
    const limite = tipoGrafico === 'estadual' ? dados.config.estadual : 0;
    const maior = Math.max(1, limite, ...linhas.map(l => l.total));
    const passo = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(p => maior / p <= 6) || 5000;
    const topo = Math.ceil(maior / passo) * passo;
    const marcas = Array.from({ length: topo / passo + 1 }, (_, n) => n * passo);
    const lugar = valor => `left:${valor / topo * 100}%`;
    const ordenadas = [...linhas].sort((a, b) => b.total - a.total || a.uf.localeCompare(b.uf));
    return h('figure', { style: 'margin:0', 'aria-label': 'Gráfico de barras: usuários por UF e situação' },
        h('ul', { class: 'legenda' },
            SERIES.map(([situacao, texto]) => h('li', { cor: CORES[situacao] }, h('i'), texto)),
            limite ? h('li', { class: 'limite' }, h('i'), `Limite por UF: ${limite}`) : null),
        h('div', { class: 'grafico' },
            h('div', { class: 'escala', 'aria-hidden': 'true' },
                marcas.map(m => h('span', { style: lugar(m) }, h('b', {}, String(m)))),
                limite ? h('span', { class: 'corte', style: lugar(limite) }) : null),
            h('ul', { class: 'barras' }, ordenadas.map(l => {
                const partes = SERIES.filter(([situacao]) => l[situacao]);
                const mostrar = e => mostrarDica(e, l, limite);
                return h('li', {
                    tabindex: '0', aopointermove: mostrar, aofocus: mostrar, aopointerleave: esconderDica, aoblur: esconderDica,
                    'aria-label': `${l.uf}: ${l.total}. ` + SERIES.map(([s, t]) => `${t}: ${l[s]}`).join('. ')
                },
                    h('span', { class: 'uf' }, l.uf === 'Sem UF' ? 's/ UF' : l.uf),
                    h('span', { class: 'pilha' }, partes.map(([s]) => h('i', { style: `width:${l[s] / topo * 100}%`, cor: CORES[s] }))),
                    h('span', { class: 'total' }, String(l.total)));
            }))));
}

function mostrarDica(evento, linha, limite) {
    const dica = el('dica');
    dica.replaceChildren(h('p', {}, `${linha.uf}: ${plural(linha.total, 'pessoa', 'pessoas')}`),
        ...SERIES.map(([s, texto]) => h('div', { cor: CORES[s] }, h('i'), h('strong', {}, String(linha[s])), texto)),
        limite ? h('div', {}, `Limite por UF: ${limite}`) : '');
    dica.hidden = false;
    const caixa = evento.currentTarget.getBoundingClientRect();
    const x = evento.clientX || caixa.left + 60;
    const y = evento.clientY || caixa.bottom;
    dica.style.left = `${Math.min(x + 14, innerWidth - dica.offsetWidth - 8)}px`;
    dica.style.top = `${y + 16 + dica.offsetHeight > innerHeight ? y - dica.offsetHeight - 12 : y + 16}px`;
}

function esconderDica() { el('dica').hidden = true; }

function noPeriodo(registro, de, ate) {
    const dia = ordemData(registro).slice(0, 10);
    return (!de || dia >= de) && (!ate || dia <= ate);
}

const campoDia = (titulo, valor, aoMudar) => h('label', {}, titulo,
    h('input', { type: 'date', value: valor, aochange: e => aoMudar(e.target.value) }));

/** Decisões do período, com a situação de hoje. Só a administração recebe o histórico. */
function historicoFiltrado() {
    const { de, ate, decisao, por } = filtrosHistorico;
    const situacoes = new Map(dados.inscricoes.map(i => [i.protocolo, i.situacao]));
    return dados.historico
        .filter(d => {
            return noPeriodo(d, de, ate) && (!decisao || d.decisao === decisao) && (!por || d.por === por);
        })
        .map(d => ({ ...d, hoje: situacoes.get(d.protocolo) || '' }))
        .reverse();
}

function telaHistorico() {
    const resumo = h('p', { class: 'ajuda' });
    const resultado = h('div', {});
    const baixarBotao = h('button', { type: 'button', aoclick: () => baixar('historico-de-decisoes', 'Histórico', COLUNAS_HISTORICO, historicoFiltrado()) }, 'Baixar em Excel');
    const preencher = () => {
        const linhas = historicoFiltrado();
        const contar = situacao => linhas.filter(d => d.decisao === situacao).length;
        resumo.textContent = `${plural(contar(APROVADA), 'aprovação', 'aprovações')} e ${plural(contar(RECUSADA), 'recusa', 'recusas')} com estes filtros.`;
        baixarBotao.disabled = !linhas.length;
        resultado.replaceChildren(linhas.length ? tabela([
            ['Pessoa', d => {
                const inscricao = dados.inscricoes.find(i => i.protocolo === d.protocolo);
                return inscricao ? botaoNome(inscricao) : d.nome;
            }],
            ['Tipo', d => [d.tipo, d.uf ? h('small', {}, d.uf) : null]],
            ['Decisão', d => h('span', { class: 'situacao', cor: CORES[d.decisao] }, d.decisao)],
            ['Decidida por', d => [d.por, d.motivo ? h('small', {}, `Motivo: ${d.motivo}`) : null]],
            ['Quando', d => d.data.slice(0, 16)],
            ['Situação hoje', d => d.hoje || '-']
        ], linhas.slice(0, mostradas)) : h('p', { class: 'vazio' }, 'Nenhuma decisão com estes filtros.'));
        if (linhas.length > mostradas) {
            resultado.append(h('button', { type: 'button', class: 'mais', aoclick: () => { mostradas += POR_VEZ; preencher(); } },
                `Mostrar mais (${linhas.length - mostradas})`));
        }
    };
    const filtrar = campo => valor => { filtrosHistorico[campo] = valor; mostradas = POR_VEZ; preencher(); };
    const autores = [...new Set(dados.historico.map(d => d.por))].sort();
    preencher();
    return [
        cabeca('h1', 'Histórico de decisões', 'Quem foi aprovado ou recusado, quando e por quem.', baixarBotao),
        h('div', { class: 'filtros' }, campoDia('De', filtrosHistorico.de, filtrar('de')), campoDia('Até', filtrosHistorico.ate, filtrar('ate')),
            campoLista('Decisão', filtrosHistorico.decisao, [['', 'Todas'], [APROVADA, 'Aprovada'], [RECUSADA, 'Recusada']], filtrar('decisao')),
            campoLista('Decidida por', filtrosHistorico.por, [['', 'Todos'], ...autores.map(a => [a, a])], filtrar('por'))),
        resumo, resultado
    ];
}

/** Entradas no painel, da mais recente para a mais antiga. Só a administração recebe estes dados. */
function acessosFiltrados() {
    const { de, ate, email } = filtrosAcesso;
    return dados.acessos.filter(a => noPeriodo(a, de, ate) && (!email || a.email === email)).reverse();
}

function telaAcessos() {
    const resumo = h('p', { class: 'ajuda' });
    const resultado = h('div', {});
    const baixarBotao = h('button', { type: 'button', aoclick: () => baixar('historico-de-acesso', 'Acessos', COLUNAS_ACESSOS, acessosFiltrados()) }, 'Baixar em Excel');
    const preencher = () => {
        const linhas = acessosFiltrados();
        const pessoas = new Set(linhas.map(a => a.email)).size;
        resumo.textContent = `${plural(linhas.length, 'entrada', 'entradas')} de ${plural(pessoas, 'pessoa', 'pessoas')} com estes filtros.`;
        baixarBotao.disabled = !linhas.length;
        resultado.replaceChildren(linhas.length ? tabela([
            ['Pessoa', a => a.nome ? [a.nome, h('small', {}, a.email)] : a.email],
            ['Perfil', a => a.perfil],
            ['Entrou em', a => a.data.slice(0, 16)]
        ], linhas.slice(0, mostradas)) : h('p', { class: 'vazio' }, 'Nenhuma entrada com estes filtros.'));
        if (linhas.length > mostradas) {
            resultado.append(h('button', { type: 'button', class: 'mais', aoclick: () => { mostradas += POR_VEZ; preencher(); } },
                `Mostrar mais (${linhas.length - mostradas})`));
        }
    };
    const filtrar = campo => valor => { filtrosAcesso[campo] = valor; mostradas = POR_VEZ; preencher(); };
    const emails = [...new Set(dados.acessos.map(a => a.email))].sort();
    preencher();
    return [
        cabeca('h1', 'Histórico de acesso', 'Quem entrou no painel e quando. Cada entrada com código conta uma vez.', baixarBotao),
        h('div', { class: 'filtros' }, campoDia('De', filtrosAcesso.de, filtrar('de')), campoDia('Até', filtrosAcesso.ate, filtrar('ate')),
            campoLista('Pessoa', filtrosAcesso.email, [['', 'Todas'], ...emails.map(e => [e, e])], filtrar('email'))),
        resumo, resultado
    ];
}

function telaAdmin() {
    const { config, equipe, administradores } = dados;
    const usadas = tipo => vagasDe({ tipo }).ocupadas;
    const abertas = h('select', { id: 'c-abertas' }, new Option('SIM', 'SIM'), new Option('NÃO', 'NÃO'));
    abertas.value = config.abertas ? 'SIM' : 'NÃO';
    const numero = tipo => h('input', { id: `c-${tipo}`, type: 'number', min: '0', max: '99999', step: '1', required: true, value: String(config[tipo]) });
    const ajuste = (id, titulo, texto, campo) => h('div', { class: 'ajuste' }, h('label', { for: id }, titulo), h('p', {}, texto), campo);
    const nome = h('input', { required: true, maxlength: '150', autocomplete: 'off' });
    const email = h('input', { type: 'email', required: true, maxlength: '200', autocomplete: 'off' });

    return [h('div', { class: 'estreito' },
        cabeca('h1', 'Administração', `Só entram nesta tela e nos históricos: ${administradores.join(' e ')}.`),
        h('section', { class: 'bloco' }, h('h2', {}, 'Vagas'),
            h('form', { aosubmit: evento => {
                evento.preventDefault();
                mudar('configurar', { config: {
                    abertas: abertas.value === 'SIM',
                    ...Object.fromEntries(Object.keys(TIPOS).map(t => [t, Number(el(`c-${t}`).value)]))
                } }, 'Vagas e inscrições atualizadas.');
            } },
                ajuste('c-abertas', 'Inscrições abertas', 'Abre ou fecha a ficha de inscrição na hora.', abertas),
                ajuste('c-estadual', 'Conselheiros Estaduais: limite por UF', 'Ao aumentar, os que estão em análise são aprovados por ordem de chegada.', numero('estadual')),
                ajuste('c-municipal', 'Conselheiros Municipais: total de vagas', `Ocupadas: ${usadas('municipal')}. Com 0, ninguém pode ser aprovado.`, numero('municipal')),
                ajuste('c-nenhum', 'Outros: total de vagas', `Ocupadas: ${usadas('nenhum')}. Com 0, ninguém pode ser aprovado.`, numero('nenhum')),
                h('button', { class: 'principal' }, 'Salvar'))),
        h('section', { class: 'bloco' }, cabeca('h2', 'Quem pode entrar no painel',
            'A equipe aprova e recusa inscrições, vê as listas e baixa os arquivos. Não muda vagas nem acessos. Ao receber o acesso, a pessoa recebe um e-mail com as instruções para entrar.'),
            h('form', { class: 'nova-pessoa', aosubmit: evento => {
                evento.preventDefault();
                mudar('incluirPessoa', { nome: nome.value.trim(), email: email.value.trim().toLowerCase() }, 'Acesso liberado. As instruções foram enviadas por e-mail.');
            } }, h('label', {}, 'Nome', nome), h('label', {}, 'E-mail', email), h('button', { class: 'principal' }, 'Dar acesso')),
            equipe.length ? tabela([
                ['Nome', p => p.nome],
                ['E-mail', p => p.email],
                ['', p => h('div', { class: 'acoes' }, h('button', {
                    type: 'button', class: 'simples', 'aria-label': `Reenviar as instruções de acesso para ${p.nome}`,
                    aoclick: () => mudar('enviarInstrucoes', { email: p.email }, `Instruções enviadas para ${p.email}.`)
                }, 'Reenviar instruções'), h('button', {
                    type: 'button', class: 'recusar', 'aria-label': `Retirar o acesso de ${p.nome}`,
                    aoclick: () => mudar('retirarPessoa', { email: p.email }, `${p.nome} não entra mais no painel.`)
                }, 'Retirar acesso'))]
            ], equipe) : h('p', { class: 'vazio' }, 'Ninguém da equipe tem acesso ainda.')))];
}

// ==========================================
// JANELAS
// ==========================================

function abrirJanela(...conteudo) {
    el('janela').replaceChildren(...conteudo);
    if (!el('janela').open) el('janela').showModal();
}

// O aviso volta para a página quando a janela fecha.
el('janela').addEventListener('close', () => document.body.append(el('aviso')));

const botaoFechar = texto => h('button', { type: 'button', class: 'simples', aoclick: () => el('janela').close() }, texto);

function abrirDetalhes(i) {
    const campos = [
        ['Situação', seloSituacao(i)], ['Tipo', TIPOS[i.tipo]], ['Protocolo', i.protocolo], ['Inscrição em', i.data],
        ['CPF', i.cpf], ['E-mail', i.email], ['Telefone', i.telefone], ['Conselho', i.conselho], ['Função', i.funcao],
        ['Local de trabalho', i.trabalho], ['Município / UF', local(i)], ['Nascimento', i.nascimento],
        ['Sexo', i.sexo], ['Etnia', i.etnia],
        ['Decisão', i.decididaPor && `${i.decididaPor}, em ${i.decididaEm}`], ['Motivo da recusa', i.motivo]
    ].filter(([, valor]) => valor);
    // Desfazer uma decisão é da administração, e só antes de a conta existir no Moodle.
    const desfazer = administra() && i.protocolo;
    const rodape = h('div', { class: 'rodape' }, botaoFechar('Fechar'));
    if (i.situacao === ANALISE || (desfazer && i.situacao === APROVADA)) {
        rodape.append(h('button', { type: 'button', class: 'recusar', aoclick: () => abrirRecusa(i) }, 'Recusar'));
    }
    if (i.situacao === ANALISE || (desfazer && i.situacao === RECUSADA)) {
        rodape.append(h('button', { type: 'button', class: 'aprovar', disabled: !podeAprovar(i), aoclick: () => aprovar(i) }, 'Aprovar'));
    }
    abrirJanela(h('h2', {}, i.nome),
        h('dl', {}, campos.flatMap(([titulo, valor]) => [h('dt', {}, titulo), h('dd', {}, valor)])), rodape);
}

function abrirRecusa(i) {
    const motivo = h('textarea', { maxlength: '300' });
    const enviar = h('input', { type: 'checkbox', checked: true });
    const texto = h('blockquote', {}, dados.textoRecusa);
    enviar.addEventListener('change', () => { texto.hidden = !enviar.checked; });
    abrirJanela(h('h2', {}, `Recusar a inscrição de ${i.nome}?`),
        h('form', { aosubmit: evento => {
            evento.preventDefault();
            mudar('decidir', { protocolo: i.protocolo, situacao: RECUSADA, motivo: motivo.value.trim(), avisar: enviar.checked },
                `Inscrição recusada: ${i.nome}.`);
        } },
            h('p', {}, h('label', {}, 'Motivo, só para a equipe (opcional)', motivo)),
            h('label', { class: 'marcar' }, enviar, 'Avisar a pessoa por e-mail, com este texto:'), texto,
            h('div', { class: 'rodape' }, botaoFechar('Cancelar'), h('button', { class: 'recusar' }, 'Recusar inscrição'))));
}

// ==========================================
// EXCEL
// ==========================================

const COLUNAS_EXCEL = [
    ['Protocolo', 'protocolo', 17], ['Data da inscrição', 'data', 20], ['Tipo', i => TIPOS[i.tipo], 26],
    ['Situação', 'situacao', 22], ['Nome completo', 'nome', 36], ['CPF', 'cpf', 16], ['E-mail', 'email', 34],
    ['Telefone', 'telefone', 17], ['Conselho', 'conselho', 48], ['UF', 'uf', 6], ['Município', 'municipio', 24],
    ['Função', 'funcao', 24], ['Local de trabalho', 'trabalho', 34], ['Data de nascimento', 'nascimento', 19],
    ['Sexo', 'sexo', 16], ['Etnia', 'etnia', 20], ['Decidida por', 'decididaPor', 32], ['Decidida em', 'decididaEm', 20],
    ['Motivo da recusa', 'motivo', 40]
];

const COLUNAS_HISTORICO = [
    ['Data da decisão', 'data', 20], ['Decisão', 'decisao', 14], ['Decidida por', 'por', 36], ['Nome completo', 'nome', 36],
    ['Tipo', 'tipo', 26], ['UF', 'uf', 6], ['Situação hoje', 'hoje', 22], ['Motivo', 'motivo', 40], ['Protocolo', 'protocolo', 17]
];

const COLUNAS_ACESSOS = [['Entrou em', 'data', 20], ['Nome', 'nome', 36], ['E-mail', 'email', 36], ['Perfil', 'perfil', 16]];

/** Colunas: [título, valor, largura]. Tudo entra como texto, exceto números. */
async function baixar(arquivo, folha, colunas, linhas) {
    const conteudo = [
        colunas.map(([titulo]) => ({ value: titulo, fontWeight: 'bold' })),
        ...linhas.map(linha => colunas.map(([, valor]) => {
            const v = typeof valor === 'function' ? valor(linha) : linha[valor];
            return v === '' || v === undefined || v === null ? null
                : { value: typeof v === 'number' ? v : String(v), type: typeof v === 'number' ? Number : String };
        }))
    ];
    const hoje = new Intl.DateTimeFormat('sv-SE').format(new Date());
    try {
        const pasta = await writeXlsxFile(conteudo, {
            sheet: folha, columns: colunas.map(([, , largura]) => ({ width: largura })), stickyRowsCount: 1
        }).toBlob();
        const endereco = URL.createObjectURL(pasta);
        h('a', { href: endereco, download: `${arquivo}-${hoje}.xlsx` }).click();
        setTimeout(() => URL.revokeObjectURL(endereco), 1000);
    } catch (erro) {
        console.error(erro);
        avisar('Não foi possível gerar o arquivo.', true);
    }
}

function baixarLista(arquivo, titulo, linhas) {
    // Colunas que a API não envia para a equipe ficam de fora do arquivo.
    const colunas = COLUNAS_EXCEL.filter(([, campo]) => !['sexo', 'etnia'].includes(campo) || administra());
    baixar(arquivo, titulo, colunas, linhas);
}

function baixarResumo() {
    baixar('inscricoes-por-uf', 'Por UF', [
        ['UF', 'uf', 10], ...SERIES.map(([situacao, texto]) => [texto, situacao, 32]), ['Total', 'total', 10], ['Recusadas', RECUSADA, 12]
    ], resumoPorUf());
}

// ==========================================
// INÍCIO
// ==========================================

async function iniciar() {
    if (!sessao) return mostrarEntrada();
    try {
        dados = await chamarApi('dados');
        mostrarPainel();
    } catch (erro) {
        mostrarEntrada(erro.message);
    }
}

iniciar();
