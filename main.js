const loginSection = document.querySelector("#login-section");
const loginForm = document.querySelector("#login-form");
const loginStatus = document.querySelector("#login-status");
const loginToggle = document.querySelector("#login-toggle");
const logoutButton = document.querySelector("#logout-button");
const wordForm = document.querySelector("#word-form");
const quoteForm = document.querySelector("#quote-form");
const wordViewerNote = document.querySelector("#word-viewer-note");
const quoteViewerNote = document.querySelector("#quote-viewer-note");
const imageFileInput = document.querySelector("#image-file-input");
const imageUrlInput = document.querySelector("#image-url-input");
const fileName = document.querySelector("#file-name");
const wordList = document.querySelector("#word-list");
const quoteList = document.querySelector("#quote-list");
const wordEmpty = document.querySelector("#word-empty");
const quoteEmpty = document.querySelector("#quote-empty");
const statusMessage = document.querySelector("#status-message");

const LEGACY_DB_NAME = "gruscionary";
const LEGACY_STORAGE_KEYS = {
  words: "gruscionary-words",
  quotes: "gruscionary-quotes",
};
const STORE_NAMES = ["words", "quotes"];

let words = [];
let quotes = [];
let isAuthenticated = false;

function showStatus(message) {
  statusMessage.textContent = message;
}

function clearStatus() {
  statusMessage.textContent = "";
}

function showLogin(message = "") {
  isAuthenticated = false;
  loginSection.hidden = false;
  updateEditorAccess();
  loginStatus.textContent = message;
  render();
}

function showApp() {
  isAuthenticated = true;
  loginSection.hidden = true;
  updateEditorAccess();
  loginStatus.textContent = "";
  render();
}

function showPublicApp() {
  isAuthenticated = false;
  loginSection.hidden = true;
  updateEditorAccess();
  render();
}

function updateEditorAccess() {
  loginToggle.hidden = isAuthenticated;
  logoutButton.hidden = !isAuthenticated;
  wordForm.hidden = !isAuthenticated;
  quoteForm.hidden = !isAuthenticated;
  wordViewerNote.hidden = isAuthenticated;
  quoteViewerNote.hidden = isAuthenticated;
}

async function apiRequest(path, { method = "GET", body } = {}) {
  const options = {
    method,
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  const response = await fetch(path, options);
  const result = await response.json();
  if (response.status === 401 && path !== "/api/login") {
    showLogin("Vaše přihlášení vypršelo. Přihlaste se prosím znovu.");
  }
  if (!response.ok) throw new Error(result.error || "Požadavek se nepodařilo dokončit.");
  return result;
}

function createDeleteButton(label, onDelete) {
  const button = document.createElement("button");
  button.className = "delete-button";
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.textContent = "×";
  button.addEventListener("click", onDelete);
  return button;
}

function updateCounts() {
  document.querySelector("#word-count").textContent = words.length;
  document.querySelector("#quote-count").textContent = quotes.length;
  document.querySelector("#word-summary").textContent =
    `${words.length} ${words.length === 1 ? "slovo" : words.length >= 2 && words.length <= 4 ? "slova" : "slov"}`;
  document.querySelector("#quote-summary").textContent =
    `${quotes.length} ${quotes.length === 1 ? "citát" : quotes.length >= 2 && quotes.length <= 4 ? "citáty" : "citátů"}`;
}

function renderWords() {
  wordList.replaceChildren();
  wordEmpty.hidden = words.length > 0;

  for (const word of words) {
    const card = document.createElement("article");
    card.className = "word-card";

    const image = document.createElement("img");
    image.className = "word-card-image";
    image.src = word.image;
    image.alt = `Obrázek ke slovu ${word.word}`;
    image.loading = "lazy";
    image.addEventListener("error", () => {
      image.hidden = true;
    }, { once: true });

    const content = document.createElement("div");
    content.className = "word-card-content";

    const title = document.createElement("h4");
    title.textContent = word.word;

    const pronunciation = document.createElement("p");
    pronunciation.className = "word-card-pronunciation";
    pronunciation.textContent = word.pronunciation;

    content.append(title, pronunciation);
    if (isAuthenticated) {
      const deleteButton = createDeleteButton(`Odebrat slovo ${word.word}`, async () => {
        try {
          await apiRequest(`/api/words/${encodeURIComponent(word.id)}`, { method: "DELETE" });
          words = words.filter((item) => item.id !== word.id);
          clearStatus();
          render();
        } catch (error) {
          showStatus(error.message);
        }
      });
      content.append(deleteButton);
    }
    card.append(image, content);
    wordList.append(card);
  }
}

function renderQuotes() {
  quoteList.replaceChildren();
  quoteEmpty.hidden = quotes.length > 0;

  for (const quote of quotes) {
    const card = document.createElement("figure");
    card.className = "quote-card";

    const mark = document.createElement("span");
    mark.className = "quote-card-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "“";

    const text = document.createElement("blockquote");
    text.textContent = quote.text;

    const caption = document.createElement("figcaption");
    caption.textContent = quote.author ? `— ${quote.author}` : "— Neznámý autor";

    card.append(mark, text, caption);
    if (isAuthenticated) {
      const deleteButton = createDeleteButton("Odebrat citát", async () => {
        try {
          await apiRequest(`/api/quotes/${encodeURIComponent(quote.id)}`, { method: "DELETE" });
          quotes = quotes.filter((item) => item.id !== quote.id);
          clearStatus();
          render();
        } catch (error) {
          showStatus(error.message);
        }
      });
      card.append(deleteButton);
    }
    quoteList.append(card);
  }
}

function render() {
  renderWords();
  renderQuotes();
  updateCounts();
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });
}

function readLegacyDatabase() {
  if (!("indexedDB" in window)) return Promise.resolve({ words: [], quotes: [] });

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LEGACY_DB_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      for (const storeName of STORE_NAMES) {
        if (!request.result.objectStoreNames.contains(storeName)) {
          request.result.createObjectStore(storeName, { keyPath: "id" });
        }
      }
    });
    request.addEventListener("error", () => reject(request.error), { once: true });
    request.addEventListener("success", () => {
      const database = request.result;
      const existingStores = STORE_NAMES.filter((name) => database.objectStoreNames.contains(name));
      if (!existingStores.length) {
        database.close();
        resolve({ words: [], quotes: [] });
        return;
      }

      const transaction = database.transaction(existingStores, "readonly");
      Promise.all(existingStores.map((name) =>
        requestResult(transaction.objectStore(name).getAll()),
      )).then((collections) => {
        const result = { words: [], quotes: [] };
        existingStores.forEach((name, index) => {
          result[name] = collections[index];
        });
        database.close();
        resolve(result);
      }).catch((error) => {
        database.close();
        reject(error);
      });
    }, { once: true });
  });
}

function readLegacyStorageCollection(key) {
  const stored = localStorage.getItem(key);
  if (stored === null) return [];
  const collection = JSON.parse(stored);
  if (!Array.isArray(collection)) throw new TypeError("Starší místní data nemají očekávaný formát.");
  return collection;
}

async function migrateLocalEntries() {
  if (localStorage.getItem("gruscionary-server-migrated") === "1") return;

  const legacyDatabase = await readLegacyDatabase();
  for (const storeName of STORE_NAMES) {
    const databaseEntries = legacyDatabase[storeName];
    const storageEntries = readLegacyStorageCollection(LEGACY_STORAGE_KEYS[storeName]);
    const entries = new Map();
    for (const entry of [...storageEntries, ...databaseEntries]) {
      if (!entry || typeof entry.id !== "string") {
        throw new TypeError("Starší místní data obsahují neplatný záznam.");
      }
      entries.set(entry.id, entry);
    }

    for (const entry of entries.values()) {
      const migratedEntry = { ...entry, createdAt: entry.createdAt || Date.now() };
      await apiRequest(`/api/${storeName}`, { method: "POST", body: migratedEntry });
    }
  }

  localStorage.setItem("gruscionary-server-migrated", "1");
  for (const key of Object.values(LEGACY_STORAGE_KEYS)) localStorage.removeItem(key);
}

async function loadCollections() {
  let migrationWarning = "";
  if (isAuthenticated) {
    try {
      await migrateLocalEntries();
    } catch (error) {
      console.error("Migraci místních záznamů se nepodařilo dokončit.", error);
      migrationWarning = "Starší záznamy z tohoto zařízení se nepodařilo přenést. Zůstaly zachovány v prohlížeči.";
    }
  }

  [words, quotes] = await Promise.all([
    apiRequest("/api/words"),
    apiRequest("/api/quotes"),
  ]);
  render();
  if (migrationWarning) showStatus(migrationWarning);
  else clearStatus();
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Vybraný obrázek se nepodařilo načíst."));
    });
    reader.addEventListener("error", () => {
      reject(reader.error || new Error("Vybraný obrázek se nepodařilo načíst."));
    });
    reader.readAsDataURL(file);
  });
}

document.querySelectorAll("[data-tab]").forEach((tab) => {
  tab.addEventListener("click", () => activateTab(tab.dataset.tab));
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextTab = tab.dataset.tab === "words" ? "quotes" : "words";
    activateTab(nextTab);
    document.querySelector(`[data-tab="${nextTab}"]`).focus();
  });
});

loginToggle.addEventListener("click", () => {
  loginSection.hidden = !loginSection.hidden;
  if (!loginSection.hidden) loginForm.elements.username.focus();
});

document.querySelectorAll("[data-open-login]").forEach((button) => {
  button.addEventListener("click", () => {
    loginSection.hidden = false;
    loginForm.elements.username.focus();
  });
});

function activateTab(name) {
  document.querySelectorAll("[data-tab]").forEach((tab) => {
    const isActive = tab.dataset.tab === name;
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
    tab.tabIndex = isActive ? 0 : -1;
  });

  document.querySelector("#words-panel").hidden = name !== "words";
  document.querySelector("#quotes-panel").hidden = name !== "quotes";
  clearStatus();
}

imageFileInput.addEventListener("change", () => {
  fileName.textContent = imageFileInput.files?.[0]?.name || "Není vybrán žádný soubor";
  imageFileInput.setCustomValidity("");
  imageUrlInput.setCustomValidity("");
});

imageUrlInput.addEventListener("input", () => {
  imageUrlInput.setCustomValidity("");
  imageFileInput.setCustomValidity("");
});

wordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearStatus();

  const file = imageFileInput.files?.[0];
  const imageUrl = imageUrlInput.value.trim();
  if (!file && !imageUrl) {
    imageUrlInput.setCustomValidity("Vložte odkaz na obrázek nebo vyberte soubor.");
    imageUrlInput.reportValidity();
    return;
  }
  if (file && !file.type.startsWith("image/")) {
    imageFileInput.setCustomValidity("Vyberte soubor s obrázkem.");
    imageFileInput.reportValidity();
    return;
  }
  if (file && file.size > 2 * 1024 * 1024) {
    imageFileInput.setCustomValidity("Vyberte obrázek menší než 2 MB.");
    imageFileInput.reportValidity();
    return;
  }

  const submitButton = wordForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const word = {
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      word: wordForm.elements.word.value.trim(),
      pronunciation: wordForm.elements.pronunciation.value.trim(),
      image: file ? await readImage(file) : imageUrl,
    };
    await apiRequest("/api/words", { method: "POST", body: word });
    words = [word, ...words];
    wordForm.reset();
    fileName.textContent = "Není vybrán žádný soubor";
    render();
    showStatus("Slovo bylo přidáno do slovníčku.");
  } catch (error) {
    showStatus(error.message || "Slovo se nepodařilo uložit.");
  } finally {
    submitButton.disabled = false;
  }
});

quoteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearStatus();

  const submitButton = quoteForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const quote = {
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      text: quoteForm.elements.quote.value.trim(),
      author: quoteForm.elements.author.value.trim(),
    };
    await apiRequest("/api/quotes", { method: "POST", body: quote });
    quotes = [quote, ...quotes];
    quoteForm.reset();
    render();
    showStatus("Citát byl uložen.");
  } catch (error) {
    showStatus(error.message || "Citát se nepodařilo uložit.");
  } finally {
    submitButton.disabled = false;
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginStatus.textContent = "";
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;

  try {
    await apiRequest("/api/login", {
      method: "POST",
      body: {
        username: loginForm.elements.username.value.trim(),
        password: loginForm.elements.password.value,
      },
    });
    loginForm.elements.password.value = "";
    showApp();
    await loadCollections();
  } catch (error) {
    if (isAuthenticated) showStatus(error.message || "Přihlášení proběhlo, ale data se nepodařilo načíst.");
    else showLogin(error.message || "Přihlášení se nepodařilo.");
  } finally {
    submitButton.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  try {
    await apiRequest("/api/logout", { method: "POST", body: {} });
  } catch (error) {
    console.error("Odhlášení na serveru se nepodařilo dokončit.", error);
  } finally {
    words = [];
    quotes = [];
    loginForm.reset();
    showPublicApp();
    logoutButton.disabled = false;
    try {
      await loadCollections();
    } catch (error) {
      showStatus(error.message || "Veřejné záznamy se nepodařilo načíst.");
    }
  }
});

async function initialize() {
  showPublicApp();
  try {
    const session = await apiRequest("/api/session");
    if (session.authenticated) showApp();
    await loadCollections();
  } catch (error) {
    showStatus("Sbírku se nepodařilo načíst. Zkontrolujte připojení k serveru a obnovte stránku.");
    console.error("Nepodařilo se načíst veřejnou sbírku.", error);
  }
}

initialize();
