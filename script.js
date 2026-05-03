const SUPABASE_URL = "https://bgfbbuqhtszqcvwwxngy.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_CZfu9RTdXZQ3gDvc4wBpUQ_fNr_m_ks";
const SESSION_KEY = "oficinaManagerSession";
const SUPPORT_WHATSAPP_NUMBER = "";
const SUPPORT_WHATSAPP_MESSAGE = "Ola, preciso de suporte no Oficina Manager.";
const READY_MESSAGE = "Olá, seu veículo já está pronto para retirada.";
const PLAN_EXPIRED_MESSAGE = "Olá, o plano da minha oficina venceu e gostaria de renovar";

const db = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

let currentUser = getSession();
let currentWorkshop = null;
let workshopsCache = [];
let clientsCache = [];
let ordersCache = [];

document.addEventListener("DOMContentLoaded", () => {
  if (document.querySelector("#loginForm")) {
    setupLoginPage();
  }

  if (document.querySelector("#logoutBtn")) {
    setupDashboardPage();
  }
});

function setupLoginPage() {
  const loginForm = document.querySelector("#loginForm");
  const setupMasterForm = document.querySelector("#setupMasterForm");
  const message = document.querySelector("#loginMessage");
  const setupMessage = document.querySelector("#setupMessage");

  if (!db) {
    message.textContent = "Nao foi possivel carregar o Supabase. Verifique sua internet e abra a pagina novamente.";
    loginForm.querySelector("button").disabled = true;
    setupMasterForm.querySelector("button").disabled = true;
    return;
  }

  if (currentUser) {
    window.location.href = "dashboard.html";
    return;
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    message.textContent = "Verificando acesso...";

    const email = document.querySelector("#loginEmail").value.trim();
    const senha = document.querySelector("#loginPassword").value.trim();

    const { data, error } = await db
      .from("usuarios")
      .select("*")
      .eq("email", email)
      .eq("senha", senha)
      .maybeSingle();

    if (error) {
      message.textContent = `Erro ao consultar usuarios: ${error.message}`;
      return;
    }

    if (!data) {
      message.textContent = "Email ou senha invalidos. Se for o primeiro acesso, crie o admin mestre abaixo.";
      return;
    }

    saveSession(data);
    window.location.href = "dashboard.html";
  });

  setupMasterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setupMessage.textContent = "Criando admin mestre...";

    const email = document.querySelector("#setupMasterEmail").value.trim();
    const senha = document.querySelector("#setupMasterPassword").value.trim();

    const { data: existing, error: selectError } = await db
      .from("usuarios")
      .select("id,email,tipo,oficina_id")
      .eq("email", email)
      .maybeSingle();

    if (selectError) {
      setupMessage.textContent = makeFriendlyError("Erro ao verificar usuario", selectError);
      return;
    }

    if (existing) {
      setupMessage.textContent = "Este email ja existe. Use-o no login acima ou escolha outro email.";
      return;
    }

    const { error: insertError } = await db.from("usuarios").insert({
      email,
      senha,
      tipo: "master",
      oficina_id: null
    });

    if (insertError) {
      setupMessage.textContent = makeFriendlyError("Erro ao criar admin", insertError);
      return;
    }

    setupMessage.textContent = "Admin criado. Agora entre usando o email e a senha cadastrados.";
    document.querySelector("#loginEmail").value = email;
    document.querySelector("#loginPassword").value = senha;
  });
}

async function setupDashboardPage() {
  if (!db) {
    showToast("Nao foi possivel carregar o Supabase. Verifique sua internet.");
    return;
  }

  if (!currentUser) {
    window.location.href = "index.html";
    return;
  }

  bindSharedEvents();

  if (currentUser.tipo === "master") {
    setupMasterPanel();
  } else {
    await setupWorkshopPanel();
  }
}

function bindSharedEvents() {
  document.querySelector("#logoutBtn").addEventListener("click", () => {
    localStorage.removeItem(SESSION_KEY);
    window.location.href = "index.html";
  });

  document.querySelectorAll(".tab-button").forEach((button) => {
    button.addEventListener("click", () => switchTab(button.dataset.tab));
  });
}

async function setupMasterPanel() {
  document.querySelector("#userTypeLabel").textContent = "Admin mestre";
  document.querySelector("#panelTitle").textContent = "Painel Mestre";
  document.querySelector("#workshopTabs").classList.add("hidden");
  document.querySelector("#planBlock").classList.add("hidden");
  hidePanels(["workshopDashboard", "clients", "orders", "settings"]);
  switchTab("masterOverview");

  document.querySelector("#workshopForm").addEventListener("submit", saveWorkshop);
  document.querySelector("#clearWorkshopFormBtn").addEventListener("click", clearWorkshopForm);
  document.querySelector("#userForm").addEventListener("submit", createUser);
  document.querySelector("#userType").addEventListener("change", updateUserWorkshopRequirement);
  bindImagePicker("workshopLogoFile", "workshopLogoData", "workshopLogoPreview", "workshopLogo");

  await loadMasterData();
}

async function setupWorkshopPanel() {
  document.querySelector("#userTypeLabel").textContent = "Painel da oficina";
  document.querySelector("#masterTabs").classList.add("hidden");
  hidePanels(["masterOverview", "masterWorkshops", "masterUsers"]);

  document.querySelector("#clientForm").addEventListener("submit", saveClient);
  document.querySelector("#cancelClientEditBtn").addEventListener("click", resetClientForm);
  document.querySelector("#clientSearch").addEventListener("input", renderClients);
  document.querySelector("#clientsList").addEventListener("click", handleClientAction);
  document.querySelector("#orderForm").addEventListener("submit", saveOrder);
  document.querySelector("#cancelOrderEditBtn").addEventListener("click", resetOrderForm);
  document.querySelector("#orderClient").addEventListener("change", updateSelectedClientSummary);
  document.querySelector("#statusFilter").addEventListener("change", renderOrders);
  document.querySelector("#ordersList").addEventListener("click", handleOrderAction);
  document.querySelector("#settingsForm").addEventListener("submit", updateWorkshopSettings);
  bindImagePicker("settingsLogoFile", "settingsLogoData", "settingsLogoPreview", "settingsLogo");

  await loadWorkshopData();
}

function switchTab(tabId) {
  document.querySelectorAll(".tab-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === tabId);
  });

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === tabId);
  });
}

function hidePanels(ids) {
  ids.forEach((id) => document.querySelector(`#${id}`).classList.remove("active"));
}

async function loadMasterData() {
  const [oficinas, usuarios, clientes, ordens] = await Promise.all([
    db.from("oficinas").select("*").order("nome"),
    db.from("usuarios").select("id,email,tipo,oficina_id"),
    db.from("clientes").select("id,oficina_id"),
    db.from("ordens_servico").select("id,oficina_id,status,pagamento,valor")
  ]);

  if (oficinas.error || usuarios.error || clientes.error || ordens.error) {
    showToast("Erro ao carregar dados do painel mestre.");
    return;
  }

  workshopsCache = oficinas.data || [];
  renderMasterStats(workshopsCache, usuarios.data || [], clientes.data || [], ordens.data || []);
  renderWorkshops();
  renderWorkshopOptions();
  renderUsers(usuarios.data || []);
}

function renderMasterStats(oficinas, usuarios, clientes, ordens) {
  const totalValue = ordens.reduce((sum, order) => sum + Number(order.valor || 0), 0);
  const finalizadas = ordens.filter((order) => order.status === "finalizado").length;

  document.querySelector("#masterStats").innerHTML = `
    <article class="stat-card"><p class="muted">Oficinas</p><div class="stat-number">${oficinas.length}</div></article>
    <article class="stat-card"><p class="muted">Usuarios</p><div class="stat-number">${usuarios.length}</div></article>
    <article class="stat-card"><p class="muted">Clientes</p><div class="stat-number">${clientes.length}</div></article>
    <article class="stat-card"><p class="muted">OS finalizadas</p><div class="stat-number">${finalizadas}</div></article>
    <article class="stat-card full-row"><p class="muted">Valor total em ordens</p><div class="stat-number">${formatMoney(totalValue)}</div></article>
  `;
}

async function saveWorkshop(event) {
  event.preventDefault();

  const id = document.querySelector("#workshopId").value;
  const payload = {
    nome: document.querySelector("#workshopName").value.trim(),
    logo: getImageValue("workshopLogoData", "workshopLogo"),
    cor: document.querySelector("#workshopColor").value,
    whatsapp: document.querySelector("#workshopWhatsapp").value.trim() || null
  };

  const result = id
    ? await db.from("oficinas").update(payload).eq("id", id)
    : await db.from("oficinas").insert(payload);

  if (result.error) {
    showToast("Nao foi possivel salvar a oficina.");
    return;
  }

  clearWorkshopForm();
  showToast(id ? "Oficina atualizada." : "Oficina criada.");
  await loadMasterData();
}

function renderWorkshops() {
  const list = document.querySelector("#workshopsList");

  if (!workshopsCache.length) {
    list.innerHTML = `<div class="empty">Nenhuma oficina cadastrada.</div>`;
    return;
  }

  list.innerHTML = workshopsCache.map((oficina) => `
    <article class="item">
      <div class="item-header">
        ${oficina.logo ? `<img class="item-photo" src="${escapeHtml(oficina.logo)}" alt="Logo de ${escapeHtml(oficina.nome)}">` : ""}
        <div>
          <div class="item-title">${escapeHtml(oficina.nome)}</div>
          <div class="item-subtitle">WhatsApp: ${escapeHtml(oficina.whatsapp || "nao informado")}</div>
        </div>
        <span class="badge" style="border: 2px solid ${escapeHtml(oficina.cor || "#146c43")}">${escapeHtml(oficina.cor || "#146c43")}</span>
      </div>
      <div class="item-actions">
        <button class="ghost-button" type="button" onclick="editWorkshop('${oficina.id}')">Editar</button>
      </div>
    </article>
  `).join("");
}

function editWorkshop(id) {
  const oficina = workshopsCache.find((item) => String(item.id) === String(id));

  if (!oficina) {
    return;
  }

  document.querySelector("#workshopId").value = oficina.id;
  document.querySelector("#workshopName").value = oficina.nome || "";
  document.querySelector("#workshopLogo").value = oficina.logo && !oficina.logo.startsWith("data:") ? oficina.logo : "";
  document.querySelector("#workshopLogoData").value = oficina.logo && oficina.logo.startsWith("data:") ? oficina.logo : "";
  updateImagePreview("workshopLogoPreview", oficina.logo);
  document.querySelector("#workshopColor").value = oficina.cor || "#146c43";
  document.querySelector("#workshopWhatsapp").value = oficina.whatsapp || "";
  switchTab("masterWorkshops");
}

function clearWorkshopForm() {
  document.querySelector("#workshopForm").reset();
  document.querySelector("#workshopId").value = "";
  document.querySelector("#workshopLogoData").value = "";
  document.querySelector("#workshopColor").value = "#146c43";
  updateImagePreview("workshopLogoPreview", "");
}

function renderWorkshopOptions() {
  const options = [`<option value="">Sem oficina</option>`]
    .concat(workshopsCache.map((oficina) => `<option value="${oficina.id}">${escapeHtml(oficina.nome)}</option>`))
    .join("");

  document.querySelector("#userWorkshop").innerHTML = options;
}

function updateUserWorkshopRequirement() {
  const isMaster = document.querySelector("#userType").value === "master";
  document.querySelector("#userWorkshop").required = !isMaster;
}

async function createUser(event) {
  event.preventDefault();

  const tipo = document.querySelector("#userType").value;
  const oficinaId = document.querySelector("#userWorkshop").value || null;

  if (tipo !== "master" && !oficinaId) {
    showToast("Selecione uma oficina para o usuario cliente.");
    return;
  }

  const payload = {
    email: document.querySelector("#userEmail").value.trim(),
    senha: document.querySelector("#userPassword").value.trim(),
    tipo,
    oficina_id: tipo === "master" ? null : oficinaId
  };

  const { error } = await db.from("usuarios").insert(payload);

  if (error) {
    showToast("Nao foi possivel criar o usuario.");
    return;
  }

  document.querySelector("#userForm").reset();
  updateUserWorkshopRequirement();
  showToast("Usuario criado.");
  await loadMasterData();
}

function renderUsers(users) {
  const list = document.querySelector("#usersList");

  if (!users.length) {
    list.innerHTML = `<div class="empty">Nenhum usuario cadastrado.</div>`;
    return;
  }

  list.innerHTML = users.map((user) => {
    const oficina = workshopsCache.find((item) => String(item.id) === String(user.oficina_id));
    return `
      <article class="item">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(user.email)}</div>
            <div class="item-subtitle">${user.tipo === "master" ? "Admin mestre" : escapeHtml(oficina ? oficina.nome : "Oficina nao encontrada")}</div>
          </div>
          <span class="badge">${escapeHtml(user.tipo)}</span>
        </div>
      </article>
    `;
  }).join("");
}

async function loadWorkshopData() {
  const oficinaId = currentUser.oficina_id;

  const [usuario, oficina, clientes, ordens] = await Promise.all([
    currentUser.id ? db.from("usuarios").select("*").eq("id", currentUser.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    db.from("oficinas").select("*").eq("id", oficinaId).maybeSingle(),
    db.from("clientes").select("*").eq("oficina_id", oficinaId).order("nome"),
    db.from("ordens_servico").select("*").eq("oficina_id", oficinaId).order("id", { ascending: false })
  ]);

  if (usuario.error || oficina.error || clientes.error || ordens.error || !oficina.data) {
    showToast("Erro ao carregar dados da oficina.");
    return;
  }

  if (usuario.data) {
    currentUser = { ...currentUser, ...usuario.data };
    localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
  }

  currentWorkshop = oficina.data;
  clientsCache = clientes.data || [];
  ordersCache = (ordens.data || []).map((order) => ({ ...order, arquivada: Boolean(order.arquivada) }));

  applyWorkshopTheme();
  setupSupportButton();

  if (!isPlanActive()) {
    showPlanBlock();
    return;
  }

  hidePlanBlock();
  fillSettingsForm();
  renderWorkshopStats();
  renderClients();
  renderClientOptions();
  updateSelectedClientSummary();
  renderOrders();
  switchTab("workshopDashboard");
}

function isPlanActive() {
  const status = String(
    currentUser.status_plano ||
    currentUser.plano_status ||
    currentWorkshop.status_plano ||
    currentWorkshop.plano_status ||
    currentWorkshop.status ||
    "ativo"
  ).toLowerCase();

  return status === "ativo";
}

function showPlanBlock() {
  document.querySelector("#workshopTabs").classList.add("hidden");
  hidePanels(["workshopDashboard", "clients", "orders", "settings"]);
  document.querySelector("#planBlock").classList.remove("hidden");
  document.querySelector("#planSupportBtn").href = buildWhatsAppUrl(getSupportNumber(), PLAN_EXPIRED_MESSAGE);
}

function hidePlanBlock() {
  document.querySelector("#planBlock").classList.add("hidden");
  document.querySelector("#workshopTabs").classList.remove("hidden");
}

function applyWorkshopTheme() {
  const color = currentWorkshop.cor || "#146c43";
  document.documentElement.style.setProperty("--primary", color);
  document.documentElement.style.setProperty("--primary-dark", darkenHex(color));
  document.querySelector("#panelTitle").textContent = currentWorkshop.nome || "Painel da Oficina";

  const logo = document.querySelector("#headerLogo");
  if (currentWorkshop.logo) {
    logo.src = currentWorkshop.logo;
    logo.classList.add("visible");
  } else {
    logo.removeAttribute("src");
    logo.classList.remove("visible");
  }
}

function renderWorkshopStats() {
  const now = new Date();
  const paidThisMonth = ordersCache
    .filter((order) => order.pagamento === "pago" && isCurrentMonth(getOrderDate(order), now))
    .reduce((sum, order) => sum + Number(order.valor || 0), 0);
  const activeOrders = ordersCache.filter((order) => !order.arquivada && isInProgressStatus(order.status)).length;
  const doneOrders = ordersCache.filter((order) => !order.arquivada && order.status === "finalizado").length;
  const pendingPayments = ordersCache.filter((order) => !order.arquivada && order.pagamento === "fiado").length;

  document.querySelector("#workshopStats").innerHTML = `
    <article class="stat-card accent"><p class="muted">Total faturado no mes</p><div class="stat-number">${formatMoney(paidThisMonth)}</div></article>
    <article class="stat-card"><p class="muted">Ordens em andamento</p><div class="stat-number">${activeOrders}</div></article>
    <article class="stat-card"><p class="muted">Ordens finalizadas</p><div class="stat-number">${doneOrders}</div></article>
    <article class="stat-card warning"><p class="muted">Pagamentos pendentes</p><div class="stat-number">${pendingPayments}</div></article>
  `;
}

function getOrderDate(order) {
  const raw = order.created_at || order.data_criacao || order.data || order.updated_at;
  return raw ? new Date(raw) : new Date();
}

function isCurrentMonth(date, now) {
  return date instanceof Date &&
    !Number.isNaN(date.valueOf()) &&
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth();
}

function fillSettingsForm() {
  document.querySelector("#settingsName").value = currentWorkshop.nome || "";
  document.querySelector("#settingsColor").value = currentWorkshop.cor || "#146c43";
  document.querySelector("#settingsWhatsapp").value = currentWorkshop.whatsapp || "";
  document.querySelector("#settingsLogo").value = currentWorkshop.logo && !currentWorkshop.logo.startsWith("data:") ? currentWorkshop.logo : "";
  document.querySelector("#settingsLogoData").value = currentWorkshop.logo && currentWorkshop.logo.startsWith("data:") ? currentWorkshop.logo : "";
  updateImagePreview("settingsLogoPreview", currentWorkshop.logo);
}

async function saveClient(event) {
  event.preventDefault();

  const id = document.querySelector("#clientId").value;
  const payload = {
    nome: document.querySelector("#clientName").value.trim(),
    telefone: document.querySelector("#clientPhone").value.trim(),
    carro: document.querySelector("#clientCar").value.trim(),
    placa: document.querySelector("#clientPlate").value.trim().toUpperCase(),
    oficina_id: currentUser.oficina_id
  };

  const result = id
    ? await db.from("clientes").update(payload).eq("id", id).eq("oficina_id", currentUser.oficina_id)
    : await db.from("clientes").insert(payload);

  if (result.error) {
    showToast("Nao foi possivel salvar o cliente.");
    return;
  }

  resetClientForm();
  showToast("Salvo com sucesso");
  await loadWorkshopData();
  switchTab("clients");
}

function resetClientForm() {
  document.querySelector("#clientForm").reset();
  document.querySelector("#clientId").value = "";
  document.querySelector("#cancelClientEditBtn").classList.add("hidden");
}

function renderClients() {
  const search = document.querySelector("#clientSearch").value.trim().toLowerCase();
  const list = document.querySelector("#clientsList");
  const clients = clientsCache.filter((client) => {
    const text = `${client.nome} ${client.telefone} ${client.carro} ${client.placa}`.toLowerCase();
    return text.includes(search);
  });

  if (!clients.length) {
    list.innerHTML = `<div class="empty">Nenhum cliente encontrado.</div>`;
    return;
  }

  list.innerHTML = clients.map((client) => {
    const whatsapp = buildWhatsAppUrl(client.telefone, READY_MESSAGE);
    return `
      <article class="item client-card">
        <div>
          <div class="item-title">${escapeHtml(client.nome)}</div>
          <div class="info-grid">
            <span><strong>Telefone</strong>${escapeHtml(client.telefone)}</span>
            <span><strong>Carro</strong>${escapeHtml(client.carro)}</span>
            <span><strong>Placa</strong>${escapeHtml(client.placa)}</span>
          </div>
        </div>
        <div class="item-actions">
          <a class="whatsapp-button" href="${whatsapp}" target="_blank" rel="noopener">WhatsApp</a>
          <button class="primary-button" type="button" data-action="new-order" data-id="${client.id}">Nova ordem</button>
          <button class="ghost-button" type="button" data-action="edit-client" data-id="${client.id}">Editar</button>
        </div>
      </article>
    `;
  }).join("");
}

function handleClientAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button) {
    return;
  }

  const client = clientsCache.find((item) => String(item.id) === String(button.dataset.id));
  if (!client) {
    return;
  }

  if (button.dataset.action === "edit-client") {
    document.querySelector("#clientId").value = client.id;
    document.querySelector("#clientName").value = client.nome || "";
    document.querySelector("#clientPhone").value = client.telefone || "";
    document.querySelector("#clientCar").value = client.carro || "";
    document.querySelector("#clientPlate").value = client.placa || "";
    document.querySelector("#cancelClientEditBtn").classList.remove("hidden");
    document.querySelector("#clientName").focus();
  }

  if (button.dataset.action === "new-order") {
    resetOrderForm();
    document.querySelector("#orderClient").value = client.id;
    updateSelectedClientSummary();
    switchTab("orders");
    document.querySelector("#orderProblem").focus();
  }
}

function renderClientOptions() {
  const select = document.querySelector("#orderClient");

  if (!clientsCache.length) {
    select.innerHTML = `<option value="">Cadastre um cliente primeiro</option>`;
    return;
  }

  select.innerHTML = `<option value="">Selecione um cliente</option>` + clientsCache.map((client) => (
    `<option value="${client.id}">${escapeHtml(client.nome)} - ${escapeHtml(client.carro)} (${escapeHtml(client.placa)})</option>`
  )).join("");
}

function updateSelectedClientSummary() {
  const summary = document.querySelector("#selectedClientSummary");
  const client = clientsCache.find((item) => String(item.id) === String(document.querySelector("#orderClient").value));

  if (!client) {
    summary.classList.add("hidden");
    summary.innerHTML = "";
    return;
  }

  summary.classList.remove("hidden");
  summary.innerHTML = `
    <span><strong>Telefone</strong>${escapeHtml(client.telefone)}</span>
    <span><strong>Carro</strong>${escapeHtml(client.carro)}</span>
    <span><strong>Placa</strong>${escapeHtml(client.placa)}</span>
  `;
}

async function saveOrder(event) {
  event.preventDefault();

  const id = document.querySelector("#orderId").value;
  const existingOrder = ordersCache.find((order) => String(order.id) === String(id));
  const payload = {
    cliente_id: document.querySelector("#orderClient").value,
    problema: document.querySelector("#orderProblem").value.trim(),
    servico: document.querySelector("#orderService").value.trim(),
    valor: Number(document.querySelector("#orderValue").value),
    status: document.querySelector("#orderStatus").value,
    pagamento: document.querySelector("#orderPayment").value,
    arquivada: existingOrder ? existingOrder.arquivada : false,
    oficina_id: currentUser.oficina_id
  };

  const result = id
    ? await db.from("ordens_servico").update(payload).eq("id", id).eq("oficina_id", currentUser.oficina_id)
    : await db.from("ordens_servico").insert(payload);

  if (result.error) {
    showToast(makeFriendlyError("Nao foi possivel salvar a ordem", result.error));
    return;
  }

  resetOrderForm();
  showToast("Salvo com sucesso");
  await loadWorkshopData();
  switchTab("orders");
}

function resetOrderForm() {
  document.querySelector("#orderForm").reset();
  document.querySelector("#orderId").value = "";
  document.querySelector("#cancelOrderEditBtn").classList.add("hidden");
  updateSelectedClientSummary();
}

function renderOrders() {
  const filter = document.querySelector("#statusFilter").value;
  const list = document.querySelector("#ordersList");
  const orders = ordersCache.filter((order) => {
    if (filter === "arquivadas") {
      return order.arquivada;
    }
    if (order.arquivada) {
      return false;
    }
    if (filter === "ativas") {
      return true;
    }
    if (filter === "finalizadas") {
      return order.status === "finalizado";
    }
    return order.status === filter;
  });

  if (!orders.length) {
    list.innerHTML = `<div class="empty">Nenhuma ordem de servico encontrada.</div>`;
    return;
  }

  list.innerHTML = orders.map((order) => {
    const client = clientsCache.find((item) => String(item.id) === String(order.cliente_id));
    const statusClass = getStatusClass(order.status);
    const whatsapp = buildWhatsAppUrl(client ? client.telefone : "", READY_MESSAGE);
    const archiveLabel = order.arquivada ? "Desarquivar" : "Arquivar";

    return `
      <article class="item order-card ${statusClass}">
        <div class="item-header">
          <div>
            <div class="item-title">${escapeHtml(client ? client.nome : "Cliente nao encontrado")}</div>
            <div class="item-subtitle">${escapeHtml(client ? `${client.carro} - ${client.placa}` : "Sem veiculo")}</div>
          </div>
          <span class="badge money">${formatMoney(order.valor || 0)}</span>
        </div>
        <div class="item-detail"><strong>Problema:</strong> ${escapeHtml(order.problema)}</div>
        <div class="badges">
          <span class="badge status ${statusClass}">${labelStatus(order.status)}</span>
          <span class="badge ${escapeHtml(order.pagamento)}">${labelPayment(order.pagamento)}</span>
        </div>
        <div class="item-actions">
          <a class="whatsapp-button" href="${whatsapp}" target="_blank" rel="noopener">WhatsApp</a>
          <button class="ghost-button" type="button" data-action="edit-order" data-id="${order.id}">Editar</button>
          <button class="primary-button" type="button" data-action="finish-order" data-id="${order.id}">Finalizar</button>
          <button class="danger-button" type="button" data-action="archive-order" data-id="${order.id}">${archiveLabel}</button>
        </div>
      </article>
    `;
  }).join("");
}

function handleOrderAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button) {
    return;
  }

  const order = ordersCache.find((item) => String(item.id) === String(button.dataset.id));
  if (!order) {
    return;
  }

  if (button.dataset.action === "edit-order") {
    document.querySelector("#orderId").value = order.id;
    document.querySelector("#orderClient").value = order.cliente_id || "";
    document.querySelector("#orderProblem").value = order.problema || "";
    document.querySelector("#orderService").value = order.servico || "";
    document.querySelector("#orderValue").value = order.valor || 0;
    document.querySelector("#orderStatus").value = normalizeStatus(order.status);
    document.querySelector("#orderPayment").value = order.pagamento || "fiado";
    document.querySelector("#cancelOrderEditBtn").classList.remove("hidden");
    updateSelectedClientSummary();
    document.querySelector("#orderProblem").focus();
  }

  if (button.dataset.action === "finish-order") {
    updateOrder(order.id, { status: "finalizado" });
  }

  if (button.dataset.action === "archive-order") {
    updateOrder(order.id, { arquivada: !order.arquivada });
  }
}

async function updateOrder(id, payload) {
  const { error } = await db
    .from("ordens_servico")
    .update(payload)
    .eq("id", id)
    .eq("oficina_id", currentUser.oficina_id);

  if (error) {
    showToast(makeFriendlyError("Nao foi possivel atualizar a ordem", error));
    return;
  }

  showToast("Salvo com sucesso");
  await loadWorkshopData();
  switchTab("orders");
}

async function updateWorkshopSettings(event) {
  event.preventDefault();

  const payload = {
    nome: document.querySelector("#settingsName").value.trim(),
    cor: document.querySelector("#settingsColor").value,
    whatsapp: document.querySelector("#settingsWhatsapp").value.trim() || null,
    logo: getImageValue("settingsLogoData", "settingsLogo")
  };

  const { error } = await db.from("oficinas").update(payload).eq("id", currentUser.oficina_id);

  if (error) {
    showToast("Nao foi possivel salvar as configuracoes.");
    return;
  }

  showToast("Salvo com sucesso");
  await loadWorkshopData();
  switchTab("settings");
}

function getSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch (error) {
    return null;
  }
}

function saveSession(user) {
  currentUser = user;
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
}

function buildWhatsAppUrl(phone, message) {
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  const text = encodeURIComponent(message);

  if (!cleanPhone) {
    return `https://wa.me/?text=${text}`;
  }

  const number = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;
  return `https://wa.me/${number}?text=${text}`;
}

function getSupportNumber() {
  return SUPPORT_WHATSAPP_NUMBER || currentWorkshop.whatsapp || "";
}

function setupSupportButton() {
  const button = document.querySelector("#supportWhatsapp");
  const supportNumber = getSupportNumber();

  if (!button || !supportNumber) {
    return;
  }

  button.href = buildWhatsAppUrl(supportNumber, SUPPORT_WHATSAPP_MESSAGE);
  button.classList.add("visible");
}

function isInProgressStatus(status) {
  return status === "em andamento" || status === "aguardando peca" || status === "aguardando peça" || status === "aguardando peÃ§a";
}

function normalizeStatus(status) {
  if (String(status).includes("aguardando")) {
    return "aguardando peca";
  }

  if (status === "finalizado") {
    return "finalizado";
  }

  return "em andamento";
}

function getStatusClass(status) {
  if (status === "finalizado") {
    return "done";
  }

  if (String(status).includes("aguardando")) {
    return "waiting";
  }

  return "pending";
}

function labelStatus(status) {
  const labels = {
    "em andamento": "Em andamento",
    "aguardando peca": "Aguardando peca",
    "aguardando peça": "Aguardando peca",
    "aguardando peÃ§a": "Aguardando peca",
    "finalizado": "Finalizado"
  };

  return labels[status] || status;
}

function labelPayment(payment) {
  const labels = {
    pago: "Pago",
    fiado: "Fiado",
    parcial: "Parcial"
  };

  return labels[payment] || payment;
}

function formatMoney(value) {
  return Number(value).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function darkenHex(hex) {
  const safeHex = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#146c43";
  const number = parseInt(safeHex.slice(1), 16);
  const r = Math.max(0, ((number >> 16) & 255) - 35);
  const g = Math.max(0, ((number >> 8) & 255) - 35);
  const b = Math.max(0, (number & 255) - 35);

  return `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

function showToast(message) {
  const toast = document.querySelector("#toast");

  if (!toast) {
    return;
  }

  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2400);
}

function bindImagePicker(fileInputId, dataInputId, previewId, urlInputId) {
  const fileInput = document.querySelector(`#${fileInputId}`);
  const urlInput = document.querySelector(`#${urlInputId}`);

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];

    if (!file) {
      return;
    }

    try {
      const imageData = await resizeImage(file, 600, 0.82);
      document.querySelector(`#${dataInputId}`).value = imageData;
      urlInput.value = "";
      updateImagePreview(previewId, imageData);
      showToast("Foto carregada.");
    } catch (error) {
      showToast("Nao foi possivel carregar a foto.");
    }
  });

  urlInput.addEventListener("input", () => {
    document.querySelector(`#${dataInputId}`).value = "";
    updateImagePreview(previewId, urlInput.value.trim());
  });
}

function getImageValue(dataInputId, urlInputId) {
  return document.querySelector(`#${dataInputId}`).value || document.querySelector(`#${urlInputId}`).value.trim() || null;
}

function updateImagePreview(previewId, source) {
  const preview = document.querySelector(`#${previewId}`);

  if (!preview) {
    return;
  }

  preview.innerHTML = source ? `<img src="${escapeHtml(source)}" alt="Previa da logo">` : "Sem foto selecionada";
}

function resizeImage(file, maxSize, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const image = new Image();

      image.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);

        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };

      image.onerror = reject;
      image.src = reader.result;
    };

    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function makeFriendlyError(prefix, error) {
  const message = error && error.message ? error.message : "erro desconhecido";

  if (message.toLowerCase().includes("row-level security")) {
    return `${prefix}: o Supabase bloqueou por RLS. Execute o arquivo supabase_setup.sql no SQL Editor do Supabase.`;
  }

  if (message.toLowerCase().includes("arquivada")) {
    return `${prefix}: crie a coluna arquivada em ordens_servico executando o supabase_setup.sql atualizado.`;
  }

  return `${prefix}: ${message}`;
}
