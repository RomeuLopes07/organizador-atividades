(() => {
  const LOCAL_STORAGE_KEY = "minhas_atividades_solo_v1";
  let supabaseClient = null;
  let usandoNuvem = false;
  let atividadesCache = [];
  let graficoProgresso = null;

  // --- Conexão com Supabase (com fallback automático para armazenamento local) ---

  function inicializarCliente() {
    const cfg = window.APP_CONFIG || {};
    const url = (cfg.SUPABASE_URL || "").trim();
    const key = (cfg.SUPABASE_ANON_KEY || "").trim();

    if (
      url &&
      key &&
      !url.includes("SEU-PROJETO") &&
      !key.includes("COLE_AQUI") &&
      window.supabase
    ) {
      supabaseClient = window.supabase.createClient(url, key);
      usandoNuvem = true;
    } else {
      usandoNuvem = false;
    }
    atualizarBadgeConexao();
  }

  function atualizarBadgeConexao() {
    const badge = document.getElementById("status-conexao");
    if (!badge) return;
    if (usandoNuvem) {
      badge.textContent = "Sincronizado (Supabase)";
      badge.className = "badge-conexao badge-online";
    } else {
      badge.textContent = "Modo Local (Navegador)";
      badge.className = "badge-conexao badge-local";
    }
  }

  function mostrarToast(mensagem, tipo = "sucesso") {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = mensagem;
    toast.className = `toast ${tipo === "erro" ? "toast-erro" : "toast-sucesso"}`;
    toast.classList.remove("oculto");
    setTimeout(() => toast.classList.add("oculto"), 4000);
  }

  // --- Persistência (Supabase ou LocalStorage) ---

  function salvarLocal(lista) {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(lista));
  }

  function lerLocal() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    } catch {
      return [];
    }
  }

  async function carregarAtividades() {
    if (usandoNuvem) {
      const { data, error } = await supabaseClient
        .from("atividades_solo")
        .select("*")
        .order("data_prevista", { ascending: true });

      if (error) {
        console.warn("Falha no Supabase, alternando para modo local:", error.message);
        usandoNuvem = false;
        atualizarBadgeConexao();
        atividadesCache = lerLocal();
      } else {
        atividadesCache = data || [];
        salvarLocal(atividadesCache);
      }
    } else {
      atividadesCache = lerLocal();
    }

    atualizarIndicadores();
    renderizarTabela();
    atualizarGrafico();
  }

  async function handleAdicionarAtividade(event) {
    event.preventDefault();

    const titulo = document.getElementById("ativ-titulo").value.trim();
    const categoria = document.getElementById("ativ-categoria").value.trim() || "Geral";
    const status = document.getElementById("ativ-status").value;
    const data_prevista = document.getElementById("ativ-data").value;

    if (!titulo || !data_prevista) {
      mostrarToast("Preencha a descrição e a data da atividade.", "erro");
      return;
    }

    const novaAtividade = {
      titulo,
      categoria,
      status,
      data_prevista
    };

    try {
      if (usandoNuvem) {
        const { error } = await supabaseClient.from("atividades_solo").insert(novaAtividade);
        if (error) throw error;
      } else {
        novaAtividade.id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
        atividadesCache.push(novaAtividade);
        salvarLocal(atividadesCache);
      }

      document.getElementById("ativ-titulo").value = "";
      mostrarToast("Atividade adicionada!", "sucesso");
      await carregarAtividades();
    } catch (err) {
      console.error("Erro ao adicionar:", err);
      mostrarToast(`Erro ao salvar: ${err.message}`, "erro");
    }
  }

  async function atualizarStatus(id, novoStatus) {
    try {
      if (usandoNuvem) {
        const { error } = await supabaseClient
          .from("atividades_solo")
          .update({ status: novoStatus })
          .eq("id", id);
        if (error) throw error;
      } else {
        atividadesCache = atividadesCache.map((a) =>
          a.id === id ? { ...a, status: novoStatus } : a
        );
        salvarLocal(atividadesCache);
      }

      mostrarToast("Status atualizado!", "sucesso");
      await carregarAtividades();
    } catch (err) {
      console.error("Erro ao atualizar status:", err);
      mostrarToast("Não foi possível atualizar o status.", "erro");
    }
  }

  async function excluirAtividade(id) {
    if (!confirm("Excluir esta atividade?")) return;

    try {
      if (usandoNuvem) {
        const { error } = await supabaseClient
          .from("atividades_solo")
          .delete()
          .eq("id", id);
        if (error) throw error;
      } else {
        atividadesCache = atividadesCache.filter((a) => a.id !== id);
        salvarLocal(atividadesCache);
      }

      mostrarToast("Atividade excluída.", "sucesso");
      await carregarAtividades();
    } catch (err) {
      console.error("Erro ao excluir:", err);
      mostrarToast("Erro ao excluir atividade.", "erro");
    }
  }

  // --- Renderização, KPIs e Gráfico ---

  function atualizarIndicadores() {
    const total = atividadesCache.length;
    const pendentes = atividadesCache.filter((a) => a.status === "Pendente").length;
    const andamento = atividadesCache.filter((a) => a.status === "Em Andamento").length;
    const concluidas = atividadesCache.filter((a) => a.status === "Concluída").length;

    document.getElementById("kpi-total").textContent = total;
    document.getElementById("kpi-pendentes").textContent = pendentes;
    document.getElementById("kpi-andamento").textContent = andamento;
    document.getElementById("kpi-concluidas").textContent = concluidas;
  }

  function renderizarTabela() {
    const tbody = document.getElementById("tbody-atividades");
    const contador = document.getElementById("contador-atividades");
    const filtroStatus = document.getElementById("filtro-status").value;
    const termoBusca = document.getElementById("filtro-busca").value.trim().toLowerCase();

    const filtradas = atividadesCache.filter((item) => {
      const bateStatus = filtroStatus === "TODOS" || item.status === filtroStatus;
      const bateTexto =
        !termoBusca ||
        item.titulo.toLowerCase().includes(termoBusca) ||
        (item.categoria || "").toLowerCase().includes(termoBusca);
      return bateStatus && bateTexto;
    });

    contador.textContent = filtradas.length;

    if (filtradas.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="texto-centro">Nenhuma atividade encontrada.</td></tr>';
      return;
    }

    tbody.innerHTML = "";
    filtradas.forEach((item) => {
      const tr = document.createElement("tr");

      const tdTitulo = document.createElement("td");
      tdTitulo.textContent = item.titulo;

      const tdCategoria = document.createElement("td");
      tdCategoria.textContent = item.categoria || "Geral";

      const tdData = document.createElement("td");
      tdData.textContent = formatarDataBR(item.data_prevista);

      const tdStatus = document.createElement("td");
      const selectStatus = document.createElement("select");
      selectStatus.className = `badge-status status-${item.status.toLowerCase().replace(/\s+/g, "-")}`;
      ["Pendente", "Em Andamento", "Concluída"].forEach((st) => {
        const opt = document.createElement("option");
        opt.value = st;
        opt.textContent = st;
        if (item.status === st) opt.selected = true;
        selectStatus.appendChild(opt);
      });
      selectStatus.addEventListener("change", () => atualizarStatus(item.id, selectStatus.value));
      tdStatus.appendChild(selectStatus);

      const tdAcoes = document.createElement("td");
      const btnExcluir = document.createElement("button");
      btnExcluir.className = "btn btn-perigo btn-sm";
      btnExcluir.textContent = "Excluir";
      btnExcluir.addEventListener("click", () => excluirAtividade(item.id));
      tdAcoes.appendChild(btnExcluir);

      tr.append(tdTitulo, tdCategoria, tdData, tdStatus, tdAcoes);
      tbody.appendChild(tr);
    });
  }

  function atualizarGrafico() {
    const ctx = document.getElementById("grafico-desempenho");
    if (!ctx) return;

    const pendentes = atividadesCache.filter((a) => a.status === "Pendente").length;
    const andamento = atividadesCache.filter((a) => a.status === "Em Andamento").length;
    const concluidas = atividadesCache.filter((a) => a.status === "Concluída").length;

    if (graficoProgresso) {
      graficoProgresso.destroy();
    }

    graficoProgresso = new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: ["Pendente", "Em Andamento", "Concluída"],
        datasets: [
          {
            data: [pendentes, andamento, concluidas],
            backgroundColor: ["#f59e0b", "#3b82f6", "#16a34a"],
            borderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "right" }
        }
      }
    });
  }

  // --- Planilhas (SheetJS) e PDF (jsPDF) ---

  function exportarPlanilha(formato) {
    if (atividadesCache.length === 0) {
      mostrarToast("Não há atividades para exportar.", "erro");
      return;
    }

    const linhas = atividadesCache.map((a) => ({
      titulo: a.titulo,
      categoria: a.categoria || "Geral",
      status: a.status,
      data: a.data_prevista
    }));

    const ws = XLSX.utils.json_to_sheet(linhas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Minhas_Atividades");
    XLSX.writeFile(wb, `minhas_atividades_${new Date().toISOString().slice(0, 10)}.${formato}`, {
      bookType: formato
    });
  }

  async function handleImportarPlanilha(event) {
    const arquivo = event.target.files[0];
    event.target.value = "";
    if (!arquivo) return;

    const ext = arquivo.name.split(".").pop().toLowerCase();
    if (!["csv", "xlsx", "xls"].includes(ext)) {
      mostrarToast("Formato inválido. Selecione um arquivo .csv ou .xlsx.", "erro");
      return;
    }

    try {
      const buffer = await arquivo.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array", cellDates: true });
      const primeiraAba = wb.SheetNames[0];
      if (!primeiraAba) throw new Error("Planilha vazia.");

      const linhas = XLSX.utils.sheet_to_json(wb.Sheets[primeiraAba], { defval: "" });
      if (!Array.isArray(linhas) || linhas.length === 0) {
        throw new Error("Nenhuma atividade encontrada na planilha.");
      }

      const statusValidos = ["Pendente", "Em Andamento", "Concluída"];
      const registros = [];

      linhas.forEach((linha, idx) => {
        const titulo = String(linha.titulo || linha.Titulo || linha.Atividade || "").trim();
        const categoria = String(linha.categoria || linha.Categoria || "Geral").trim() || "Geral";
        let status = String(linha.status || linha.Status || "Pendente").trim();
        const dataBruta = linha.data || linha.Data || linha.data_prevista || "";

        if (!titulo) {
          throw new Error(`Linha ${idx + 2}: a coluna 'titulo' é obrigatória.`);
        }

        if (!statusValidos.includes(status)) status = "Pendente";

        const dataFormatada = normalizarData(dataBruta) || new Date().toISOString().slice(0, 10);

        registros.push({
          titulo,
          categoria,
          status,
          data_prevista: dataFormatada
        });
      });

      if (usandoNuvem) {
        const { error } = await supabaseClient.from("atividades_solo").insert(registros);
        if (error) throw error;
      } else {
        registros.forEach((r) => {
          r.id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
          atividadesCache.push(r);
        });
        salvarLocal(atividadesCache);
      }

      mostrarToast(`${registros.length} atividade(s) importada(s) com sucesso!`, "sucesso");
      await carregarAtividades();
    } catch (err) {
      console.error("Erro na importação:", err);
      mostrarToast(`Erro ao importar: ${err.message}`, "erro");
    }
  }

  function normalizarData(valor) {
    if (!valor) return null;
    if (valor instanceof Date && !isNaN(valor)) return valor.toISOString().slice(0, 10);
    const str = String(valor).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const matchBR = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (matchBR) return `${matchBR[3]}-${matchBR[2]}-${matchBR[1]}`;
    return null;
  }

  function formatarDataBR(isoDate) {
    if (!isoDate) return "-";
    const [ano, mes, dia] = String(isoDate).slice(0, 10).split("-");
    return `${dia}/${mes}/${ano}`;
  }

  function exportarPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    doc.setFontSize(16);
    doc.text("Relatório Pessoal de Atividades", 14, 18);

    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Gerado em: ${new Date().toLocaleString("pt-BR")}`, 14, 25);

    const linhas = atividadesCache.map((a) => [
      a.titulo,
      a.categoria || "Geral",
      formatarDataBR(a.data_prevista),
      a.status
    ]);

    doc.autoTable({
      startY: 32,
      head: [["Atividade", "Categoria", "Data", "Status"]],
      body: linhas,
      theme: "grid",
      headStyles: { fillColor: [15, 76, 129] }
    });

    doc.save(`minhas_atividades_${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  // --- Inicialização ---

  document.addEventListener("DOMContentLoaded", () => {
    // Define data de hoje como padrão no formulário
    const campoData = document.getElementById("ativ-data");
    if (campoData) campoData.value = new Date().toISOString().slice(0, 10);

    document.getElementById("form-atividade").addEventListener("submit", handleAdicionarAtividade);
    document.getElementById("filtro-status").addEventListener("change", renderizarTabela);
    document.getElementById("filtro-busca").addEventListener("input", renderizarTabela);
    document.getElementById("btn-exportar-xlsx").addEventListener("click", () => exportarPlanilha("xlsx"));
    document.getElementById("btn-exportar-csv").addEventListener("click", () => exportarPlanilha("csv"));
    document.getElementById("input-planilha").addEventListener("change", handleImportarPlanilha);
    document.getElementById("btn-exportar-pdf").addEventListener("click", exportarPDF);

    inicializarCliente();
    carregarAtividades();
  });
})();