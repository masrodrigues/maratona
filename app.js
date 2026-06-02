const API_BASE_URL = "/api";
const TOKEN_KEY = "trackseries_token";
const THEME_KEY = "trackseries_theme";

const appState = {
  user: null,
  libraryItems: [],
  searchResults: [],
  authMode: "login",
  currentRoute: location.hash.replace("#", "") || "dashboard",
  activeDetailsId: null,
};

const elements = {
  authView: document.querySelector("#authView"),
  workspace: document.querySelector("#workspace"),
  authForm: document.querySelector("#authForm"),
  authMessage: document.querySelector("#authMessage"),
  nameInput: document.querySelector("#nameInput"),
  emailInput: document.querySelector("#emailInput"),
  passwordInput: document.querySelector("#passwordInput"),
  authSubmit: document.querySelector("#authSubmit"),
  accountPanel: document.querySelector("#accountPanel"),
  routeEyebrow: document.querySelector("#routeEyebrow"),
  routeTitle: document.querySelector("#routeTitle"),
  quickSearchForm: document.querySelector("#quickSearchForm"),
  quickSearchInput: document.querySelector("#quickSearchInput"),
  appShell: document.querySelector(".app-shell"),
  dashboardView: document.querySelector("#dashboardView"),
  searchView: document.querySelector("#searchView"),
  libraryView: document.querySelector("#libraryView"),
  detailsView: document.querySelector("#detailsView"),
};

document.querySelectorAll("[data-auth-mode]").forEach((button) => {
  button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
});

document.querySelectorAll("[data-action='toggle-theme']").forEach((button) => {
  button.addEventListener("click", toggleTheme);
});

document.querySelectorAll(".nav-link").forEach((link) => {
  link.addEventListener("click", () => {
    appState.currentRoute = link.dataset.route;
    appState.activeDetailsId = null;
    render();
  });
});

elements.authForm.addEventListener("submit", handleAuthSubmit);
elements.quickSearchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = elements.quickSearchInput.value.trim();
  if (!query) return;
  appState.currentRoute = "search";
  location.hash = "search";
  renderSearch(query);
});

window.addEventListener("hashchange", () => {
  appState.currentRoute = location.hash.replace("#", "") || "dashboard";
  appState.activeDetailsId = null;
  render();
});

bootstrap();

async function bootstrap() {
  applyTheme(getStoredTheme());
  setAuthMode(appState.authMode);
  const token = getToken();

  if (token) {
    try {
      const response = await api("/auth/me");
      appState.user = response.user;
      await refreshLibrary();
    } catch {
      localStorage.removeItem(TOKEN_KEY);
    }
  }

  render();
}

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

async function api(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
      ...(options.headers || {}),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.message || "Erro na requisicao.");
  }

  return payload;
}

function setAuthMode(mode) {
  appState.authMode = mode;
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.classList.toggle("active", button.dataset.authMode === mode);
  });
  document.querySelectorAll(".register-only").forEach((field) => {
    field.classList.toggle("hidden", mode !== "register");
  });
  elements.authSubmit.textContent = mode === "register" ? "Criar conta" : "Entrar";
  elements.authMessage.textContent = "";
  syncThemeButtons();
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  elements.authMessage.textContent = "";
  const name = elements.nameInput.value.trim();
  const email = elements.emailInput.value.trim().toLowerCase();
  const password = elements.passwordInput.value;
  const endpoint = appState.authMode === "register" ? "/auth/register" : "/auth/login";

  try {
    const payload = await api(endpoint, {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setToken(payload.token);
    appState.user = payload.user;
    await refreshLibrary();
    render();
  } catch (error) {
    elements.authMessage.textContent = error.message;
  }
}

function logout() {
  localStorage.removeItem(TOKEN_KEY);
  appState.user = null;
  appState.libraryItems = [];
  render();
}

async function refreshLibrary() {
  const payload = await api("/library");
  appState.libraryItems = payload.items;
}

async function render() {
  const isLoggedIn = Boolean(appState.user);
  elements.authView.classList.toggle("hidden", isLoggedIn);
  elements.workspace.classList.toggle("hidden", !isLoggedIn);
  document.querySelector(".sidebar").classList.toggle("hidden", !isLoggedIn);
  elements.appShell.classList.toggle("auth-mode", !isLoggedIn);

  if (!isLoggedIn) {
    setAuthMode(appState.authMode);
    return;
  }

  renderAccount(appState.user);
  updateNav();

  if (appState.currentRoute === "search") {
    renderSearch();
  } else if (appState.currentRoute === "library") {
    await renderLibrary();
  } else if (appState.currentRoute === "details" && appState.activeDetailsId) {
    await renderDetails(appState.activeDetailsId);
  } else {
    await renderDashboard();
  }
}

function renderAccount(user) {
  elements.accountPanel.innerHTML = `
    <div>
      <strong>${escapeHtml(user.name)}</strong>
      <small>${escapeHtml(user.email)}</small>
    </div>
    <button class="theme-toggle" type="button" data-action="toggle-theme" title="${getStoredTheme() === "dark" ? "Tema claro" : "Tema escuro"}" aria-label="${getStoredTheme() === "dark" ? "Tema claro" : "Tema escuro"}"></button>
    <button class="ghost-button" type="button" data-action="logout">Sair</button>
  `;
  elements.accountPanel.querySelector("[data-action='logout']").addEventListener("click", logout);
  elements.accountPanel.querySelector("[data-action='toggle-theme']").addEventListener("click", toggleTheme);
  syncThemeButtons();
}

function getStoredTheme() {
  return localStorage.getItem(THEME_KEY) || "light";
}

function applyTheme(theme) {
  const normalizedTheme = theme === "dark" ? "dark" : "light";
  document.body.dataset.theme = normalizedTheme;
  localStorage.setItem(THEME_KEY, normalizedTheme);
  syncThemeButtons();
}

function toggleTheme() {
  applyTheme(getStoredTheme() === "dark" ? "light" : "dark");
  if (appState.user) {
    renderAccount(appState.user);
  }
}

function syncThemeButtons() {
  const label = getStoredTheme() === "dark" ? "Tema claro" : "Tema escuro";
  document.querySelectorAll("[data-action='toggle-theme']").forEach((button) => {
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
  });
}

function updateNav() {
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.route === appState.currentRoute);
  });
  Object.values(pickViews()).forEach((view) => view.classList.add("hidden"));
}

function pickViews() {
  return {
    dashboard: elements.dashboardView,
    search: elements.searchView,
    library: elements.libraryView,
    details: elements.detailsView,
  };
}

function showView(route, eyebrow, title) {
  Object.values(pickViews()).forEach((view) => view.classList.add("hidden"));
  pickViews()[route].classList.remove("hidden");
  elements.routeEyebrow.textContent = eyebrow;
  elements.routeTitle.textContent = title;
}

async function renderDashboard() {
  appState.currentRoute = "dashboard";
  showView("dashboard", "Dashboard", "Sua atividade");
  elements.dashboardView.innerHTML = loadingState("Carregando dashboard...");

  const dashboard = await api("/dashboard");
  const suggestions = await api("/suggestions/top");
  const { summary, watching, completed, notStarted } = dashboard;

  elements.dashboardView.innerHTML = `
    <div class="metrics">
      ${metric("Series", summary.totalSeries)}
      ${metric("Em andamento", summary.watching)}
      ${metric("Finalizadas", summary.completed)}
      ${metric("Progresso medio", `${summary.averageProgress}%`)}
    </div>

    ${sectionHeading("Continuar assistindo", `${watching.length} em andamento`)}
    ${watching.length ? seriesGrid(watching) : emptyState("Nada em andamento", "Adicione uma serie ou marque um episodio para iniciar o acompanhamento.")}

    ${sectionHeading("Finalizadas", `${completed.length} concluidas`)}
    ${completed.length ? seriesGrid(completed) : emptyState("Nenhuma serie finalizada", "Quando todos os episodios forem marcados, a serie aparece aqui.")}

    ${sectionHeading("Nao iniciadas", `${notStarted.length} aguardando`)}
    ${notStarted.length ? seriesGrid(notStarted) : ""}

    ${sectionHeading("Sugestoes Top 10", "Curadoria inicial para descobrir novas series")}
    ${seriesGrid(suggestions.suggestions)}
  `;
  bindSeriesActions(elements.dashboardView);
}

async function renderLibrary() {
  appState.currentRoute = "library";
  showView("library", "Biblioteca", "Minha lista");
  await refreshLibrary();

  elements.libraryView.innerHTML = appState.libraryItems.length
    ? `
      ${sectionHeading("Todas as series", `${appState.libraryItems.length} na biblioteca`)}
      ${seriesGrid(appState.libraryItems)}
    `
    : emptyState("Sua biblioteca esta vazia", "Busque uma serie e adicione para acompanhar temporadas e episodios.");

  bindSeriesActions(elements.libraryView);
}

function renderSearch(initialQuery = "") {
  appState.currentRoute = "search";
  showView("search", "Busca", "Encontrar series");
  if (initialQuery) {
    elements.quickSearchInput.value = initialQuery;
  }

  elements.searchView.innerHTML = `
    <div id="searchResults">
      ${
        appState.searchResults.length
          ? seriesGrid(appState.searchResults)
          : emptyState("Pesquise uma serie", "Use o campo de busca no topo para consultar dados, imagens, temporadas e episodios no TVmaze.")
      }
    </div>
  `;

  bindSeriesActions(elements.searchView);
  if (initialQuery) searchSeries(initialQuery);
}

async function searchSeries(query) {
  const results = elements.searchView.querySelector("#searchResults");
  results.innerHTML = loadingState("Buscando series...");

  try {
    const payload = await api(`/search/series?query=${encodeURIComponent(query)}`);
    appState.searchResults = payload.results.map((series) => ({
      series,
      progress: { total: 0, watched: 0, percentage: 0 },
      watchedEpisodes: [],
    }));

    results.innerHTML = appState.searchResults.length
      ? seriesGrid(appState.searchResults)
      : emptyState("Nenhum resultado", "Tente buscar pelo titulo original ou por uma palavra do nome.");

    bindSeriesActions(results);
  } catch {
    results.innerHTML = emptyState("Busca indisponivel", "Nao foi possivel consultar a API externa agora.");
  }
}

async function renderDetails(seriesId, viewportState = null) {
  appState.currentRoute = "details";
  appState.activeDetailsId = String(seriesId);
  showView("details", "Detalhes", "Temporadas e episodios");
  elements.detailsView.innerHTML = loadingState("Carregando detalhes...");

  try {
    const payload = await api(`/series/${seriesId}`);
    await refreshLibrary();
    const show = payload.series;
    const libraryItem = appState.libraryItems.find((item) => item.series.id === show.id);
    const progress = libraryItem?.progress || { total: totalEpisodes(show), watched: 0, percentage: 0 };
    const inLibrary = Boolean(libraryItem);
    const watchedEpisodes = new Set(libraryItem?.watchedEpisodes || []);
    const openSeasonNumber = viewportState?.seasonNumber || firstOpenSeasonNumber() || 1;

    elements.detailsView.innerHTML = `
      <div class="details-layout">
        <aside class="poster-panel">
          <img src="${show.image}" alt="Capa de ${escapeHtml(show.name)}" />
          <div class="poster-actions">
            ${
              inLibrary
                ? `<button class="danger-button" type="button" data-action="remove" data-id="${show.id}">Remover da lista</button>`
                : `<button class="primary-button" type="button" data-action="add" data-id="${show.id}">Adicionar a minha lista</button>`
            }
            <button class="secondary-button" type="button" data-action="back">Voltar</button>
          </div>
        </aside>
        <div class="details-copy">
          <h3>${escapeHtml(show.name)}</h3>
          <span class="badge">${progress.watched}/${progress.total} episodios assistidos</span>
          <p>${escapeHtml(show.summary || "Sem sinopse disponivel.")}</p>
          <div class="progress-track" aria-label="Progresso de ${progress.percentage}%">
            <div class="progress-fill" style="width:${progress.percentage}%"></div>
          </div>
          <div class="season-list">
            ${show.seasons.map((season) => renderSeason(show, season, inLibrary, watchedEpisodes, openSeasonNumber)).join("")}
          </div>
        </div>
      </div>
    `;

    elements.detailsView.querySelector("[data-action='back']").addEventListener("click", () => {
      appState.currentRoute = inLibrary ? "library" : "search";
      render();
    });

    elements.detailsView.querySelectorAll("[data-action='add']").forEach((button) => {
      button.addEventListener("click", async () => {
        await addToLibrary(show.id);
        await renderDetails(show.id);
      });
    });

    elements.detailsView.querySelectorAll("[data-action='remove']").forEach((button) => {
      button.addEventListener("click", async () => {
        await removeFromLibrary(show.id);
        await renderLibrary();
      });
    });

    elements.detailsView.querySelectorAll("[data-episode-id]").forEach((checkbox) => {
      checkbox.addEventListener("change", async () => {
        const viewportState = captureDetailsViewportState(checkbox);
        await toggleEpisode(show.id, checkbox.dataset.episodeId, checkbox.checked);
        await renderDetails(show.id, viewportState);
      });
    });

    elements.detailsView.querySelectorAll("[data-season-watch]").forEach((button) => {
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        const viewportState = captureDetailsViewportState(button);
        await toggleSeason(show.id, button.dataset.seasonNumber, button.dataset.seasonWatch === "add");
        await renderDetails(show.id, viewportState);
      });
    });

    restoreDetailsViewportState(viewportState);
  } catch {
    elements.detailsView.innerHTML = emptyState("Detalhes indisponiveis", "Nao foi possivel carregar temporadas e episodios agora.");
  }
}

function firstOpenSeasonNumber() {
  const openSeason = elements.detailsView.querySelector(".season[open]");
  return openSeason ? Number(openSeason.dataset.season) : null;
}

function captureDetailsViewportState(sourceElement) {
  const season = sourceElement.closest(".season");
  return {
    seasonNumber: season ? Number(season.dataset.season) : firstOpenSeasonNumber(),
    scrollY: window.scrollY,
  };
}

function restoreDetailsViewportState(viewportState) {
  if (!viewportState) return;
  requestAnimationFrame(() => {
    window.scrollTo({ top: viewportState.scrollY, left: 0, behavior: "auto" });
  });
}

function renderSeason(show, season, inLibrary, watchedEpisodes, openSeasonNumber) {
  const watchedInSeason = season.episodes.filter((episode) => watchedEpisodes.has(String(episode.id))).length;
  const seasonComplete = season.episodes.length > 0 && watchedInSeason === season.episodes.length;

  return `
    <details class="season" data-season="${season.number}" ${season.number === openSeasonNumber ? "open" : ""}>
      <summary>
        <span>
          <strong>Temporada ${season.number}</strong>
          <small>${watchedInSeason}/${season.episodes.length} assistidos</small>
        </span>
        ${
          inLibrary
            ? `<button class="season-action" type="button" data-season-number="${season.number}" data-season-watch="${seasonComplete ? "remove" : "add"}">${seasonComplete ? "Desmarcar temporada" : "Marcar temporada"}</button>`
            : `<span>${season.episodes.length} episodios</span>`
        }
      </summary>
      <div class="episode-list">
        ${season.episodes
          .map((episode) => {
            const watched = watchedEpisodes.has(String(episode.id));
            return `
              <label class="episode-row">
                <input type="checkbox" data-episode-id="${episode.id}" ${watched ? "checked" : ""} ${inLibrary ? "" : "disabled"} />
                <span>
                  <strong>${episode.number}. ${escapeHtml(episode.name)}</strong>
                  <small>${episode.airdate || "Sem data"}${episode.runtime ? ` · ${episode.runtime} min` : ""}</small>
                </span>
                <span class="badge">${watched ? "Assistido" : "Pendente"}</span>
              </label>
            `;
          })
          .join("")}
      </div>
    </details>
  `;
}

async function addToLibrary(seriesId) {
  await api("/library/series", {
    method: "POST",
    body: JSON.stringify({ seriesId }),
  });
  await refreshLibrary();
}

async function removeFromLibrary(seriesId) {
  await api(`/library/series/${seriesId}`, { method: "DELETE" });
  await refreshLibrary();
}

async function toggleEpisode(seriesId, episodeId, checked) {
  await api(`/library/series/${seriesId}/episodes/${episodeId}/watch`, {
    method: checked ? "POST" : "DELETE",
  });
  await refreshLibrary();
}

async function toggleSeason(seriesId, seasonNumber, checked) {
  await api(`/library/series/${seriesId}/seasons/${seasonNumber}/watch`, {
    method: checked ? "POST" : "DELETE",
  });
  await refreshLibrary();
}

function bindSeriesActions(root) {
  root.querySelectorAll("[data-action='details']").forEach((button) => {
    button.addEventListener("click", () => renderDetails(button.dataset.id));
  });

  root.querySelectorAll("[data-action='add']").forEach((button) => {
    button.addEventListener("click", async () => {
      button.textContent = "Adicionando...";
      await addToLibrary(button.dataset.id);
      button.textContent = "Na lista";
      button.disabled = true;
    });
  });
}

function seriesGrid(items) {
  return `
    <div class="series-grid">
      ${items.map((item) => seriesCard(item)).join("")}
    </div>
  `;
}

function seriesCard(item) {
  const show = item.series;
  const progress = item.progress || { total: 0, watched: 0, percentage: 0 };
  const inLibrary = appState.libraryItems.some((libraryItem) => libraryItem.series.id === show.id);
  const status = progress.total
    ? `${progress.watched}/${progress.total} episodios`
    : inLibrary
      ? "Carregue detalhes"
      : "Disponivel na API";

  return `
    <article class="series-card">
      <img src="${show.image}" alt="Capa de ${escapeHtml(show.name)}" loading="lazy" />
      <div class="series-content">
        <div>
          <h4>${escapeHtml(show.name)}</h4>
          <p>${escapeHtml(show.summary || "Sem sinopse disponivel.")}</p>
        </div>
        <div>
          <div class="status-line">
            <span>${status}</span>
            <span>${progress.percentage}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${progress.percentage}%"></div>
          </div>
        </div>
        <div class="card-actions">
          <button type="button" data-action="details" data-id="${show.id}">Detalhes</button>
          ${
            inLibrary
              ? `<button type="button" data-action="details" data-id="${show.id}">Continuar</button>`
              : `<button type="button" data-action="add" data-id="${show.id}">Adicionar</button>`
          }
        </div>
      </div>
    </article>
  `;
}

function totalEpisodes(show) {
  return show.seasons?.reduce((sum, season) => sum + season.episodes.length, 0) || 0;
}

function metric(label, value) {
  return `
    <div class="metric">
      <span>${label}</span>
      <strong>${value}</strong>
    </div>
  `;
}

function sectionHeading(title, meta) {
  return `
    <div class="section-heading">
      <h3>${title}</h3>
      <p>${meta}</p>
    </div>
  `;
}

function emptyState(title, copy) {
  return `
    <div class="empty-state">
      <div>
        <h3>${title}</h3>
        <p>${copy}</p>
      </div>
    </div>
  `;
}

function loadingState(copy) {
  return `
    <div class="loading-state">
      <p>${copy}</p>
    </div>
  `;
}

function escapeHtml(value = "") {
  const element = document.createElement("div");
  element.textContent = value;
  return element.innerHTML;
}
