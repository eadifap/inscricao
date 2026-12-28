const el = id => document.getElementById(id);

const DEMONSTRACAO = !API_URL;
const SEGUNDOS_REENVIO = 60;

const ESTADOS = {
    AC: ['Acre', 'do'], AL: ['Alagoas', 'de'], AP: ['Amapá', 'do'], AM: ['Amazonas', 'do'],
    BA: ['Bahia', 'da'], CE: ['Ceará', 'do'], DF: ['Distrito Federal', 'do'],
    ES: ['Espírito Santo', 'do'], GO: ['Goiás', 'de'], MA: ['Maranhão', 'do'],
    MT: ['Mato Grosso', 'de'], MS: ['Mato Grosso do Sul', 'de'], MG: ['Minas Gerais', 'de'],
    PA: ['Pará', 'do'], PB: ['Paraíba', 'da'], PR: ['Paraná', 'do'], PE: ['Pernambuco', 'de'],
    PI: ['Piauí', 'do'], RJ: ['Rio de Janeiro', 'do'], RN: ['Rio Grande do Norte', 'do'],
    RS: ['Rio Grande do Sul', 'do'], RO: ['Rondônia', 'de'], RR: ['Roraima', 'de'],
    SC: ['Santa Catarina', 'de'], SP: ['São Paulo', 'de'], SE: ['Sergipe', 'de'],
    TO: ['Tocantins', 'do']
};

const DDDS = new Set((
    '11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 ' +
    '51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 ' +
    '91 92 93 94 95 96 97 98 99'
).split(' '));

let dados = null;
let codigoConfirmado = '';
let ocupado = false;
let relogioReenvio = null;

// ==========================================
// VALIDAÇÃO
// ==========================================

const digitos = texto => texto.replace(/\D/g, '');

function cpfValido(texto) {
    const n = digitos(texto);
    if (n.length !== 11 || /^(\d)\1+$/.test(n)) return false;
    return [9, 10].every(tamanho => {
        let soma = 0;
        for (let i = 0; i < tamanho; i++) soma += Number(n[i]) * (tamanho + 1 - i);
        return (soma * 10) % 11 % 10 === Number(n[tamanho]);
    });
}

/** Celular: DDD + 9 + 8 dígitos. Fixo: DDD + 8 dígitos, começando de 2 a 5. */
function telefoneValido(texto) {
    const n = digitos(texto);
    return DDDS.has(n.slice(0, 2)) && /^..(9\d{8}|[2-5]\d{7})$/.test(n);
}

/** Data de hoje em AAAA-MM-DD, no horário de quem preenche. */
function hoje() {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
        .map(n => String(n).padStart(2, '0')).join('-');
}

const nascimentoValido = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '1900-01-01' && v < hoje();

const tipoEscolhido = () =>
    document.querySelector('input[name=tipo]:checked')?.value || '';

const noConselho = () => ['estadual', 'municipal'].includes(tipoEscolhido());
const outraFuncao = () => noConselho() && el('funcao').value === 'Outro';

/** Cada regra devolve a mensagem de erro, ou vazio quando está tudo certo. */
const REGRAS = {
    nome: v => /\S{2,}\s+\S{2,}/.test(v) ? '' : 'Informe nome e sobrenome.',
    cpf: v => cpfValido(v) ? '' : 'CPF inválido. Confira os números.',
    telefone: v => telefoneValido(v) ? '' : 'Telefone inválido. Informe o DDD e o número.',
    conselho: v => v || tipoEscolhido() !== 'estadual' ? '' : 'Escolha o conselho estadual.',
    uf: v => v || tipoEscolhido() !== 'municipal' ? '' : 'Escolha o estado.',
    municipio: v => v || tipoEscolhido() !== 'municipal' ? '' : 'Escolha o município.',
    funcao: v => v || !noConselho() ? '' : 'Escolha a função.',
    'outra-funcao': v => v.length > 1 || !outraFuncao() ? '' : 'Escreva a sua função.',
    trabalho: v => v.length > 1 || tipoEscolhido() !== 'nenhum' ? '' : 'Informe onde você trabalha.',
    nascimento: v => nascimentoValido(v) ? '' : 'Informe uma data de nascimento válida.',
    sexo: v => v ? '' : 'Escolha uma das opções.',
    etnia: v => v ? '' : 'Escolha uma das opções.',
    email: v => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(v) ? '' : 'Informe um e-mail válido.'
};

function mostrarErro(caixa, controles, id, texto) {
    let aviso = el(`erro-${id}`);
    if (!aviso && texto) {
        aviso = document.createElement('p');
        aviso.id = `erro-${id}`;
        aviso.className = 'erro';
        caixa.append(aviso);
    }
    if (aviso) {
        aviso.textContent = texto;
        aviso.hidden = !texto;
    }
    controles.forEach(controle => {
        controle.setAttribute('aria-invalid', String(Boolean(texto)));
        const ajuda = controle.id === 'email' ? 'ajuda-email ' : '';
        controle.setAttribute('aria-describedby', (ajuda + (texto ? `erro-${id}` : '')).trim());
    });
    return !texto;
}

function validarCampo(id) {
    const controle = el(id);
    return mostrarErro(controle.closest('.campo'), [controle], id, REGRAS[id](controle.value.trim()));
}

function validarTipo() {
    const opcoes = document.querySelector('.opcoes');
    return mostrarErro(opcoes, [...opcoes.querySelectorAll('input')], 'tipo',
        tipoEscolhido() ? '' : 'Escolha uma das opções.');
}

const DECLARACOES = ['ciencia', 'veracidade'];

function validarDeclaracao(id) {
    return mostrarErro(el(id).closest('.campo'), [el(id)], id,
        el(id).checked ? '' : 'Marque esta declaração para continuar.');
}

/** Valida os campos de uma etapa e leva a pessoa ao primeiro erro. */
function validarEtapa(nome) {
    const etapa = el(`etapa-${nome}`);
    const resultados = Object.keys(REGRAS).filter(id => etapa.contains(el(id))).map(validarCampo);
    if (nome === 'dados') {
        resultados.push(validarTipo(), ...DECLARACOES.map(validarDeclaracao));
    }
    if (resultados.every(Boolean)) return true;
    etapa.querySelector('[aria-invalid=true]').focus();
    return false;
}

// ==========================================
// MÁSCARAS E LISTAS
// ==========================================

function mascaraCpf(texto) {
    return digitos(texto).slice(0, 11)
        .replace(/(\d{3})(\d)/, '$1.$2')
        .replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
        .replace(/(\d{3})(\d{1,2})$/, (tudo, a, b, posicao) => posicao === 8 ? `${a}-${b}` : tudo);
}

function mascaraTelefone(texto) {
    let n = digitos(texto);
    if (n.length > 11 && n.startsWith('55')) n = n.slice(2);
    n = n.slice(0, 11);
    if (n.length < 3) return n;
    const corte = n.length === 11 ? 7 : 6;
    return `(${n.slice(0, 2)}) ${n.slice(2, corte)}` + (n.length > corte ? `-${n.slice(corte)}` : '');
}

/** Aplica a máscara sem tirar o cursor do lugar em que a pessoa está editando. */
function ligarMascara(id, mascara) {
    el(id).addEventListener('input', evento => {
        const campo = evento.target;
        const antes = digitos(campo.value.slice(0, campo.selectionStart)).length;
        const noFim = campo.selectionStart === campo.value.length;
        campo.value = mascara(campo.value);
        if (noFim) return;
        let posicao = 0;
        for (let vistos = 0; vistos < antes && posicao < campo.value.length; posicao++) {
            if (/\d/.test(campo.value[posicao])) vistos++;
        }
        campo.setSelectionRange(posicao, posicao);
    });
}

function preencherLista(lista, convite, opcoes) {
    lista.replaceChildren(new Option(convite, ''),
        ...opcoes.map(([valor, texto]) => new Option(texto, valor)));
}

function nomeConselho(uf) {
    const [nome, preposicao] = ESTADOS[uf];
    return uf === 'DF'
        ? 'Conselho de Educação do Distrito Federal'
        : `Conselho Estadual de Educação ${preposicao} ${nome}`;
}

function atualizarTipo() {
    document.querySelectorAll('[data-tipo]').forEach(bloco => {
        bloco.hidden = !bloco.dataset.tipo.split(' ').includes(tipoEscolhido());
    });
    validarTipo();
}

function atualizarFuncao() {
    el('bloco-outra-funcao').hidden = el('funcao').value !== 'Outro';
}

function atualizarMunicipios() {
    const uf = el('uf').value;
    preencherLista(el('municipio'), uf ? 'Selecione o município' : 'Escolha antes o estado',
        (MUNICIPIOS[uf] || []).map(nome => [nome, nome]));
    el('municipio').disabled = !uf;
}

// ==========================================
// COMUNICAÇÃO COM A API
// ==========================================

/** Com pedido, envia (POST). Sem pedido, consulta se as inscrições estão abertas (GET). */
async function chamarApi(pedido) {
    if (DEMONSTRACAO) return simularApi(pedido);

    let resposta;
    try {
        // Texto simples evita a verificação prévia (CORS preflight), que o
        // Apps Script não responde.
        const http = await fetch(API_URL, pedido && {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(pedido)
        });
        resposta = await http.json();
    } catch (erro) {
        console.error(erro);
        throw new Error('Não foi possível falar com o sistema. Verifique sua conexão e tente novamente.');
    }
    if (!resposta.sucesso) {
        const erro = new Error(resposta.mensagem);
        erro.codigoExpirado = resposta.codigoExpirado;
        throw erro;
    }
    return resposta;
}

async function simularApi(pedido) {
    if (!pedido) return { sucesso: true, aberta: true };
    await new Promise(pronto => setTimeout(pronto, 500));
    if (pedido.acao === 'verificarCodigo' && pedido.codigo !== '123456') {
        throw new Error('Código incorreto. Confira e tente novamente.');
    }
    if (pedido.acao !== 'concluir') return { sucesso: true };
    return { sucesso: true, nova: true, protocolo: 'EXEMPLO-0001' };
}

// ==========================================
// ETAPAS
// ==========================================

function mostrarMensagem(texto, falha = false) {
    el('mensagem').textContent = texto;
    el('mensagem').classList.toggle('falha', falha);
}

function mostrarEtapa(nome) {
    const etapas = ['dados', 'codigo', 'cadastro', 'sucesso'];
    const atual = etapas.indexOf(nome);
    ['aviso', ...etapas].forEach(etapa => { el(`etapa-${etapa}`).hidden = etapa !== nome; });
    [...el('passos').children].forEach((passo, i) => {
        passo.classList.toggle('feito', i < atual || nome === 'sucesso');
        if (i === atual) passo.setAttribute('aria-current', 'step');
        else passo.removeAttribute('aria-current');
    });
    mostrarMensagem('');
    document.querySelector('main').scrollIntoView({ block: 'start' });
}

async function executar(aviso, acao) {
    if (ocupado) return;
    ocupado = true;
    const botoes = [...document.querySelectorAll('main button')].filter(b => !b.disabled);
    botoes.forEach(botao => { botao.disabled = true; });
    mostrarMensagem(aviso);
    try {
        await acao();
    } catch (erro) {
        mostrarMensagem(erro.message, true);
    } finally {
        botoes.forEach(botao => { botao.disabled = false; });
        ocupado = false;
        if (relogioReenvio) el('reenviar').disabled = true;
    }
}

function contarReenvio() {
    clearInterval(relogioReenvio);
    const libera = Date.now() + SEGUNDOS_REENVIO * 1000;
    const atualizar = () => {
        const faltam = Math.ceil((libera - Date.now()) / 1000);
        el('reenviar').disabled = faltam > 0;
        el('reenviar').textContent = faltam > 0 ? `Reenviar código em ${faltam} s` : 'Reenviar código';
        if (faltam <= 0) {
            clearInterval(relogioReenvio);
            relogioReenvio = null;
        }
    };
    relogioReenvio = setInterval(atualizar, 1000);
    atualizar();
}

function lerDados() {
    const tipo = tipoEscolhido();
    return {
        nome: el('nome').value.trim().replace(/\s+/g, ' '),
        cpf: digitos(el('cpf').value),
        telefone: digitos(el('telefone').value),
        tipo,
        conselho: tipo === 'estadual' ? el('conselho').value : '',
        uf: tipo === 'municipal' ? el('uf').value : '',
        municipio: tipo === 'municipal' ? el('municipio').value : '',
        funcao: !noConselho() ? '' : outraFuncao() ? el('outra-funcao').value.trim() : el('funcao').value,
        trabalho: tipo === 'nenhum' ? el('trabalho').value.trim() : '',
        email: el('email').value.trim().toLowerCase(),
        ciencia: el('ciencia').checked,
        veracidade: el('veracidade').checked
    };
}

function descreverVinculo(d) {
    if (d.tipo === 'nenhum') return [['Local de trabalho', d.trabalho]];
    const conselho = d.tipo === 'estadual'
        ? nomeConselho(d.conselho)
        : `Conselho Municipal de Educação, ${d.municipio} (${d.uf})`;
    return [['Conselho', conselho], ['Função', d.funcao]];
}

function mostrarSucesso(resposta) {
    el('titulo-sucesso').textContent = resposta.nova ? 'Inscrição confirmada' : 'Você já está inscrito(a)';
    el('texto-sucesso').textContent = resposta.nova
        ? 'Guarde o número do protocolo.'
        : 'Já existe uma inscrição com estes dados. Este é o protocolo dela.';
    const linhas = [['Protocolo', resposta.protocolo]];
    if (resposta.nova) {
        linhas.push(['Nome', dados.nome], ...descreverVinculo(dados), ['E-mail', dados.email]);
    }
    el('recibo').replaceChildren(...linhas.map(([titulo, valor]) => {
        const linha = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = titulo;
        dd.textContent = valor;
        linha.append(dt, dd);
        return linha;
    }));
    mostrarEtapa('sucesso');
    el('titulo-sucesso').focus({ preventScroll: true });
}

el('etapa-dados').addEventListener('submit', evento => {
    evento.preventDefault();
    if (ocupado || !validarEtapa('dados')) return;
    dados = lerDados();
    executar('Enviando o código...', async () => {
        await chamarApi({ acao: 'enviarCodigo', dados });
        el('email-destino').textContent = dados.email;
        el('codigo').value = '';
        mostrarEtapa('codigo');
        contarReenvio();
        el('codigo').focus({ preventScroll: true });
    });
});

el('etapa-codigo').addEventListener('submit', evento => {
    evento.preventDefault();
    const codigo = el('codigo').value;
    if (codigo.length !== 6) {
        mostrarMensagem('Digite os 6 dígitos do código.', true);
        el('codigo').focus();
        return;
    }
    executar('Conferindo o código...', async () => {
        const resposta = await chamarApi({ acao: 'verificarCodigo', dados, codigo });
        if (resposta.jaInscrito) {
            mostrarSucesso(resposta);
            return;
        }
        codigoConfirmado = codigo;
        mostrarEtapa('cadastro');
        el('titulo-cadastro').focus({ preventScroll: true });
    });
});

el('etapa-cadastro').addEventListener('submit', evento => {
    evento.preventDefault();
    if (ocupado || !validarEtapa('cadastro')) return;
    const cadastro = {
        nascimento: el('nascimento').value,
        sexo: el('sexo').value,
        etnia: el('etnia').value
    };
    executar('Concluindo a inscrição...', async () => {
        let resposta;
        try {
            resposta = await chamarApi({
                acao: 'concluir', dados: { ...dados, ...cadastro }, codigo: codigoConfirmado
            });
        } catch (erro) {
            if (erro.codigoExpirado) {
                el('codigo').value = '';
                mostrarEtapa('codigo');
            }
            throw erro;
        }
        mostrarSucesso(resposta);
    });
});

el('reenviar').addEventListener('click', () => {
    executar('Enviando um novo código...', async () => {
        await chamarApi({ acao: 'enviarCodigo', dados });
        el('codigo').value = '';
        contarReenvio();
        mostrarMensagem('Novo código enviado.');
    });
});

el('voltar').addEventListener('click', () => mostrarEtapa('dados'));

// ==========================================
// INÍCIO
// ==========================================

el('aviso-demo').hidden = !DEMONSTRACAO;
el('nascimento').max = hoje();
ligarMascara('cpf', mascaraCpf);
ligarMascara('telefone', mascaraTelefone);
el('codigo').addEventListener('input', () => { el('codigo').value = digitos(el('codigo').value).slice(0, 6); });

preencherLista(el('conselho'), 'Selecione o conselho', Object.keys(ESTADOS).map(uf => [uf, nomeConselho(uf)]));
preencherLista(el('uf'), 'Selecione o estado',
    Object.keys(ESTADOS).filter(uf => MUNICIPIOS[uf]).map(uf => [uf, ESTADOS[uf][0]]));
atualizarMunicipios();

el('uf').addEventListener('change', atualizarMunicipios);
el('funcao').addEventListener('change', atualizarFuncao);
atualizarFuncao();
document.querySelectorAll('input[name=tipo]').forEach(opcao => opcao.addEventListener('change', atualizarTipo));
DECLARACOES.forEach(id => el(id).addEventListener('change', () => validarDeclaracao(id)));

// Mostrar ou tirar um erro muda a altura da página. Se isso acontecer entre
// apertar e soltar o botão do mouse, o clique cai no lugar errado; por isso a
// validação espera o clique terminar.
let ponteiroApertado = false;
document.addEventListener('pointerdown', () => { ponteiroApertado = true; }, true);
['pointerup', 'pointercancel'].forEach(tipo => {
    document.addEventListener(tipo, () => { ponteiroApertado = false; }, true);
});

function depoisDoClique(acao) {
    if (!ponteiroApertado) return acao();
    const aoSoltar = () => {
        document.removeEventListener('pointerup', aoSoltar);
        document.removeEventListener('pointercancel', aoSoltar);
        setTimeout(acao);
    };
    document.addEventListener('pointerup', aoSoltar);
    document.addEventListener('pointercancel', aoSoltar);
}

Object.keys(REGRAS).forEach(id => {
    el(id).addEventListener('change', () => depoisDoClique(() => {
        if (el(id).value) validarCampo(id);
    }));
});

async function iniciar() {
    el('etapa-aviso').hidden = false;
    el('texto-aviso').textContent = 'Carregando...';
    try {
        const config = await chamarApi();
        if (config.aberta) {
            el('etapa-aviso').hidden = true;
            el('etapa-dados').hidden = false;
        } else {
            el('texto-aviso').textContent = 'As inscrições não estão abertas no momento.';
        }
    } catch (erro) {
        el('texto-aviso').textContent = erro.message;
    }
}

iniciar();
