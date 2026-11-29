// ============================================================================
// INICIALIZAÇÃO E ESTADO GLOBAL
// ============================================================================
const CHAVE_SESSAO = "cosampa_sessao_usuario";

let usuarioAtual = null;
let listaColaboradores = [];
let listaAtividades = [];
let graficoInstancia = null;

// ============================================================================
// UTILITÁRIOS DE SESSÃO E CLIENTE SUPABASE
// ============================================================================
function obterSessaoSalva() {
  try {
    const bruto = localStorage.getItem(CHAVE_SESSAO);
    return bruto ? JSON.parse(bruto) : null;
  } catch {
    localStorage.removeItem(CHAVE_SESSAO);
    return null;
  }
}

/**
 * Cria o cliente Supabase injetando o cabeçalho 'x-usuario-login' quando há sessão.
 * Esse cabeçalho é validado pelas políticas de Row Level Security (RLS) no banco.
 */
function criarClienteSupabase() {
  const sessao = obterSessaoSalva();
  const headers = {};
  if (sessao?.login) {
    headers["x-usuario-login"] = sessao.login;
  }

  return window.supabase.createClient(
    window.APP_CONFIG.SUPABASE_URL,
    window.APP_CONFIG.SUPABASE_ANON_KEY,
    { global: { headers } }
  );
}

function exibirToast(mensagem, tipo = "sucesso") {
  const toast = document.getElementById("toast");
  toast.textContent = mensagem;
  toast.className = `toast ${tipo === "erro" ? "toast-erro" : "toast-sucesso"}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.classList.add("oculto");
  }, 4500);
}

function formatarDataBR(isoDate) {
  if (!isoDate) return "-";
  const [ano, mes, dia] = isoDate.split("-");
  return `${dia}/${mes}/${ano}`;
}

// ============================================================================
// CONTROLE DE TELAS E AUTENTICAÇÃO SIMULADA
// ============================================================================
function verificarProtecaoDeRota() {
  usuarioAtual = obterSessaoSalva();
  const telaLogin = document.getElementById("tela-login");
  const telaSistema = document.getElementById("tela-sistema");

  if (!usuarioAtual || !usuarioAtual.login) {
    telaSistema.classList.add("oculto");
    telaLogin.classList.remove("oculto");
    return false;
  }

  telaLogin.classList.add("oculto");
  telaSistema.classList.remove("oculto");
  document.getElementById("info-usuario-logado").textContent =
    `${usuarioAtual.login} (${usuarioAtual.cargo})`;
  return true;
}

document.getElementById("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const loginInput = document.getElementById("login-usuario").value.trim().toLowerCase();
  const senhaInput = document.getElementById("login-senha").value;
  const erroEl = document.getElementById("erro-login");
  const btnEntrar = document.getElementById("btn-entrar");

  erroEl.classList.add("oculto");
  btnEntrar.disabled = true;
  btnEntrar.textContent = "Autenticando...";

  try {
    const sb = criarClienteSupabase();
    const { data, error } = await sb.rpc("autenticar_usuario", {
      p_login: loginInput,
      p_senha: senhaInput,
    });

    if (error) throw new Error(error.message);

    if (!data || data.length === 0) {
      erroEl.textContent = "Usuário ou senha inválidos. Verifique seus dados.";
      erroEl.classList.remove("oculto");
      return;
    }

    // Salva apenas dados não sensíveis na sessão
    localStorage.setItem(CHAVE_SESSAO, JSON.stringify(data[0]));
    document.getElementById("form-login").reset();

    if (verificarProtecaoDeRota()) {
      await inicializarPainel();
    }
  } catch (err) {
    erroEl.textContent = `Falha ao conectar com o servidor: ${err.message}`;
    erroEl.classList.remove("oculto");
  } finally {
    btnEntrar.disabled = false;
    btnEntrar.textContent = "Entrar no Sistema";
  }
});

document.getElementById("btn-sair").addEventListener("click", () => {
  localStorage.removeItem(CHAVE_SESSAO);
  usuarioAtual = null;
  verificarProtecaoDeRota();
});

// ============================================================================
// CARREGAMENTO DE COLABORADORES E ATIVIDADES
// ============================================================================
async function inicializarPainel() {
  // Define data atual como padrão no formulário
  document.getElementById("ativ-data").valueAsDate = new Date();
  await carregarColaboradores();
  await carregarAtividades();
}

async function carregarColaboradores() {
  const sb = criarClienteSupabase();
  const { data, error } = await sb
    .from("usuarios_publicos")
    .select("id, login, email, cargo")
    .order("login", { ascending: true });

  if (error) {
    exibirToast(`Erro ao carregar equipe: ${error.message}`, "erro");
    return;
  }

  listaColaboradores = data || [];
  const select = document.getElementById("ativ-responsavel");
  select.innerHTML = listaColaboradores
    .map((u) => `<option value="${u.login}">${u.login} — ${u.cargo}</option>`)
    .join("");
}

async function carregarAtividades() {
  const sb = criarClienteSupabase();
  const { data, error } = await sb
    .from("atividades")
    .select("*")
    .order("data_entrega", { ascending: true });

  if (error) {
    exibirToast(`Erro ao carregar atividades: ${error.message}`, "erro");
    return;
  }

  listaAtividades = data || [];
  renderizarTabelaAtividades();
  renderizarGraficoDesempenho();
}

// ============================================================================
// GESTÃO DE ATIVIDADES (ADICIONAR, ALTERAR STATUS, EXCLUIR)
// ============================================================================
document.getElementById("form-atividade").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!verificarProtecaoDeRota()) return;

  const titulo = document.getElementById("ativ-titulo").value.trim();
  const responsavel_login = document.getElementById("ativ-responsavel").value;
  const status = document.getElementById("ativ-status").value;
  const data_entrega = document.getElementById("ativ-data").value;

  const sb = criarClienteSupabase();
  const { error } = await sb.from("atividades").insert({
    titulo,
    responsavel_login,
    status,
    data_entrega,
    criado_por: usuarioAtual.login,
  });

  if (error) {
    exibirToast(`Não foi possível adicionar a atividade: ${error.message}`, "erro");
    return;
  }

  document.getElementById("ativ-titulo").value = "";
  exibirToast("Atividade registrada com sucesso!");
  await carregarAtividades();
});

async function atualizarStatusAtividade(id, novoStatus) {
  if (!verificarProtecaoDeRota()) return;

  const sb = criarClienteSupabase();
  const { error } = await sb
    .from("atividades")
    .update({ status: novoStatus })
    .eq("id", id);

  if (error) {
    exibirToast(`Erro ao atualizar status: ${error.message}`, "erro");
    return;
  }

  exibirToast("Status atualizado.");
  await carregarAtividades();
}

async function excluirAtividade(id) {
  if (!verificarProtecaoDeRota()) return;
  if (!confirm("Deseja realmente excluir esta atividade?")) return;

  const sb = criarClienteSupabase();
  const { error } = await sb.from("atividades").delete().eq("id", id);

  if (error) {
    exibirToast(`Erro ao excluir atividade: ${error.message}`, "erro");
    return;
  }

  exibirToast("Atividade excluída.");
  await carregarAtividades();
}

function renderizarTabelaAtividades() {
  const tbody = document.getElementById("tbody-atividades");
  const filtro = document.getElementById("filtro-status").value;

  const filtradas = filtro === "TODOS"
    ? listaAtividades
    : listaAtividades.filter((a) => a.status === filtro);

  document.getElementById("contador-atividades").textContent = filtradas.length;

  if (filtradas.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="texto-centro">Nenhuma atividade encontrada.</td></tr>`;
    return;
  }

  const mapaCargos = Object.fromEntries(
    listaColaboradores.map((c) => [c.login, c.cargo])
  );

  tbody.innerHTML = filtradas
    .map((ativ) => {
      const cargo = mapaCargos[ativ.responsavel_login] || "-";
      const classeStatus = `status-${ativ.status.replace(/\s+/g, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")}`;

      return `
        <tr>
          <td><strong>${ativ.titulo}</strong></td>
          <td>${ativ.responsavel_login}</td>
          <td>${cargo}</td>
          <td>${formatarDataBR(ativ.data_entrega)}</td>
          <td>
            <select aria-label="Alterar status" onchange="atualizarStatusAtividade('${ativ.id}', this.value)">
              <option value="Pendente" ${ativ.status === "Pendente" ? "selected" : ""}>Pendente</option>
              <option value="Em Andamento" ${ativ.status === "Em Andamento" ? "selected" : ""}>Em Andamento</option>
              <option value="Concluída" ${ativ.status === "Concluída" ? "selected" : ""}>Concluída</option>
            </select>
          </td>
          <td>
            <button class="btn btn-perigo" onclick="excluirAtividade('${ativ.id}')">Excluir</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

document.getElementById("filtro-status").addEventListener("change", renderizarTabelaAtividades);

// ============================================================================
// CADASTRO DE NOVOS COLABORADORES VIA EDGE FUNCTION
// ============================================================================
document.getElementById("form-colaborador").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!verificarProtecaoDeRota()) return;

  const email = document.getElementById("colab-email").value.trim().toLowerCase();
  const cargo = document.getElementById("colab-cargo").value.trim();
  const btn = document.getElementById("btn-cadastrar-colab");

  btn.disabled = true;
  btn.textContent = "Cadastrando e enviando e-mail...";

  try {
    const response = await fetch(
      `${window.APP_CONFIG.SUPABASE_URL}/functions/v1/cadastrar-colaborador`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": window.APP_CONFIG.SUPABASE_ANON_KEY,
          "Authorization": `Bearer ${window.APP_CONFIG.SUPABASE_ANON_KEY}`,
          "x-usuario-login": usuarioAtual.login,
        },
        body: JSON.stringify({ email, cargo }),
      }
    );

    const resultado = await response.json();

    if (!response.ok) {
      throw new Error(resultado.erro || "Falha ao cadastrar colaborador.");
    }

    // Exibe apenas confirmação sem mostrar a senha na tela
    exibirToast(resultado.mensagem, "sucesso");
    document.getElementById("form-colaborador").reset();
    await carregarColaboradores();
    renderizarGraficoDesempenho();
  } catch (err) {
    exibirToast(err.message, "erro");
  } finally {
    btn.disabled = false;
    btn.textContent = "Cadastrar e Enviar Senha por E-mail";
  }
});

// ============================================================================
// GRÁFICO DE DESEMPENHO (CHART.JS)
// ============================================================================
function calcularDesempenhoPorMembro() {
  return listaColaboradores.map((membro) => {
    const concluidas = listaAtividades.filter(
      (a) => a.responsavel_login === membro.login && a.status === "Concluída"
    ).length;
    const total = listaAtividades.filter(
      (a) => a.responsavel_login === membro.login
    ).length;

    return {
      login: membro.login,
      cargo: membro.cargo,
      concluidas,
      total,
    };
  });
}

function renderizarGraficoDesempenho() {
  const ctx = document.getElementById("grafico-desempenho").getContext("2d");
  const dados = calcularDesempenhoPorMembro();

  if (graficoInstancia) {
    graficoInstancia.destroy();
  }

  graficoInstancia = new Chart(ctx, {
    type: "bar",
    data: {
      labels: dados.map((d) => d.login),
      datasets: [
        {
          label: "Atividades Concluídas",
          data: dados.map((d) => d.concluidas),
          backgroundColor: "#0f4c81",
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          ticks: { stepSize: 1 },
        },
      },
      plugins: {
        legend: { display: false },
      },
    },
  });
}

// ============================================================================
// IMPORTAÇÃO E EXPORTAÇÃO DE PLANILHAS (SHEETJS)
// ============================================================================
function montarDadosExportacao() {
  return listaAtividades.map((a) => ({
    titulo: a.titulo,
    responsavel: a.responsavel_login,
    status: a.status,
    data: a.data_entrega,
  }));
}

document.getElementById("btn-exportar-xlsx").addEventListener("click", () => {
  const dados = montarDadosExportacao();
  const ws = XLSX.utils.json_to_sheet(dados);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Atividades");
  XLSX.writeFile(wb, "atividades_cosampa.xlsx");
});

document.getElementById("btn-exportar-csv").addEventListener("click", () => {
  const dados = montarDadosExportacao();
  const ws = XLSX.utils.json_to_sheet(dados);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "atividades_cosampa.csv";
  link.click();
});

document.getElementById("input-planilha").addEventListener("change", async (e) => {
  const arquivo = e.target.files[0];
  if (!arquivo) return;

  const extensao = arquivo.name.split(".").pop().toLowerCase();
  if (!["csv", "xlsx", "xls"].includes(extensao)) {
    exibirToast("Formato inválido. Selecione um arquivo .csv ou .xlsx.", "erro");
    e.target.value = "";
    return;
  }

  try {
    const buffer = await arquivo.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    const primeiraAba = workbook.SheetNames[0];
    if (!primeiraAba) {
      throw new Error("A planilha está vazia.");
    }

    const linhas = XLSX.utils.sheet_to_json(workbook.Sheets[primeiraAba], { defval: "" });
    if (linhas.length === 0) {
      throw new Error("Nenhum registro encontrado na planilha.");
    }

    const loginsValidos = new Set(listaColaboradores.map((c) => c.login));
    const statusValidos = new Set(["Pendente", "Em Andamento", "Concluída"]);
    const registrosParaInserir = [];

    for (let i = 0; i < linhas.length; i++) {
      const row = linhas[i];
      const titulo = String(row.titulo || row.Titulo || "").trim();
      const responsavel = String(row.responsavel || row.Responsavel || "").trim().toLowerCase();
      const status = String(row.status || row.Status || "Pendente").trim();
      const dataRaw = String(row.data || row.Data || "").trim();

      if (!titulo || !responsavel || !dataRaw) {
        throw new Error(`Linha ${i + 2}: colunas 'titulo', 'responsavel' e 'data' são obrigatórias.`);
      }

      if (!loginsValidos.has(responsavel)) {
        throw new Error(`Linha ${i + 2}: responsável '${responsavel}' não está cadastrado.`);
      }

      if (!statusValidos.has(status)) {
        throw new Error(`Linha ${i + 2}: status '${status}' inválido. Use: Pendente, Em Andamento ou Concluída.`);
      }

      if (!/^\d{4}-\d{2}-\d{2}$/.test(dataRaw)) {
        throw new Error(`Linha ${i + 2}: data '${dataRaw}' inválida. Use o formato AAAA-MM-DD.`);
      }

      registrosParaInserir.push({
        titulo,
        responsavel_login: responsavel,
        status,
        data_entrega: dataRaw,
        criado_por: usuarioAtual.login,
      });
    }

    const sb = criarClienteSupabase();
    const { error } = await sb.from("atividades").insert(registrosParaInserir);
    if (error) throw new Error(error.message);

    exibirToast(`${registrosParaInserir.length} atividade(s) importada(s) com sucesso!`);
    await carregarAtividades();
  } catch (err) {
    exibirToast(`Falha na importação: ${err.message}`, "erro");
  } finally {
    e.target.value = "";
  }
});

// ============================================================================
// EXPORTAÇÃO EM PDF (JSPDF + AUTOTABLE)
// ============================================================================
document.getElementById("btn-exportar-pdf").addEventListener("click", () => {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  doc.setFontSize(15);
  doc.text("Relatório de Atividades e Desempenho - Grupo Cosampa", 14, 18);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Gerado por: ${usuarioAtual.login} em ${new Date().toLocaleString("pt-BR")}`, 14, 25);

  // Tabela 1: Resumo de Desempenho por Integrante
  const desempenho = calcularDesempenhoPorMembro();
  doc.setFontSize(12);
  doc.setTextColor(0);
  doc.text("1. Desempenho da Equipe", 14, 35);

  doc.autoTable({
    startY: 39,
    head: [["Integrante", "Cargo", "Concluídas", "Total Atribuído"]],
    body: desempenho.map((d) => [d.login, d.cargo, d.concluidas, d.total]),
    theme: "grid",
    headStyles: { fillColor: [15, 76, 129] },
  });

  // Tabela 2: Lista Completa de Atividades
  const posY = doc.lastAutoTable.finalY + 12;
  doc.text("2. Lista de Atividades", 14, posY);

  doc.autoTable({
    startY: posY + 4,
    head: [["Atividade", "Responsável", "Data", "Status"]],
    body: listaAtividades.map((a) => [
      a.titulo,
      a.responsavel_login,
      formatarDataBR(a.data_entrega),
      a.status,
    ]),
    theme: "striped",
    headStyles: { fillColor: [30, 41, 59] },
  });

  doc.save("relatorio_atividades_cosampa.pdf");
});

// ============================================================================
// BOOT DA APLICAÇÃO
// ============================================================================
window.addEventListener("DOMContentLoaded", async () => {
  if (verificarProtecaoDeRota()) {
    await inicializarPainel();
  }
});