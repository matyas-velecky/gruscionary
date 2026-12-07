const wordForm = document.querySelector("#word-form");
const quoteForm = document.querySelector("#quote-form");
const imageFileInput = document.querySelector("#image-file-input");
const imageUrlInput = document.querySelector("#image-url-input");
const fileName = document.querySelector("#file-name");
const wordList = document.querySelector("#word-list");
const quoteList = document.querySelector("#quote-list");
const wordEmpty = document.querySelector("#word-empty");
const quoteEmpty = document.querySelector("#quote-empty");
const statusMessage = document.querySelector("#status-message");

const supabaseUrl = window.GRUSCIONARY_CONFIG?.supabaseUrl?.replace(/\/+$/, "");
const supabasePublishableKey = window.GRUSCIONARY_CONFIG?.supabasePublishableKey;
const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);
const supabaseConfigMessage =
  "Doplňte URL projektu a veřejný klíč Supabase v souboru config.js.";
let words = [];
let quotes = [];

function showStatus(message) {
  statusMessage.textContent = message;
}

function clearStatus() {
  statusMessage.textContent = isSupabaseConfigured ? "" : supabaseConfigMessage;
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

    if (word.image) {
      const image = document.createElement("img");
      image.className = "word-card-image";
      image.src = word.image;
      image.alt = `Obrázek ke slovu ${word.word}`;
      image.loading = "lazy";
      image.addEventListener("error", () => {
        image.hidden = true;
      }, { once: true });
      card.append(image);
    }

    const content = document.createElement("div");
    content.className = "word-card-content";

    const title = document.createElement("h4");
    title.textContent = word.word;

    const pronunciation = document.createElement("p");
    pronunciation.className = "word-card-pronunciation";
    pronunciation.textContent = word.pronunciation;

    content.append(title, pronunciation);
    card.append(content);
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
    quoteList.append(card);
  }
}

function render() {
  renderWords();
  renderQuotes();
  updateCounts();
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

async function apiRequest(table, { method = "GET", body } = {}) {
  const url = new URL(`${supabaseUrl}/rest/v1/${table}`);
  const headers = {
    Accept: "application/json",
    apikey: supabasePublishableKey,
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=representation";
  } else {
    url.searchParams.set("select", "*");
    url.searchParams.set("order", "created_at.desc");
  }

  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const responseText = await response.text();
  let result;
  try {
    result = responseText ? JSON.parse(responseText) : null;
  } catch {
    result = null;
  }
  if (!response.ok) {
    throw new Error(
      result?.message || result?.hint || `Databáze vrátila chybu (${response.status}).`,
    );
  }
  if (method === "POST") {
    if (!Array.isArray(result) || !result[0]) {
      throw new Error("Databáze nevrátila uložený záznam.");
    }
    return result[0];
  }
  if (!Array.isArray(result)) {
    throw new Error("Databáze vrátila neočekávaná data.");
  }
  return result;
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
      word: wordForm.elements.word.value.trim(),
      pronunciation: wordForm.elements.pronunciation.value.trim(),
      image: file ? await readImage(file) : imageUrl,
    };
    const savedWord = await apiRequest("words", { method: "POST", body: word });
    words = [savedWord, ...words];
    wordForm.reset();
    fileName.textContent = "Není vybrán žádný soubor";
    render();
    showStatus("Slovo bylo přidáno do společného slovníčku.");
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
      text: quoteForm.elements.quote.value.trim(),
      author: quoteForm.elements.author.value.trim(),
    };
    const savedQuote = await apiRequest("quotes", { method: "POST", body: quote });
    quotes = [savedQuote, ...quotes];
    quoteForm.reset();
    render();
    showStatus("Citát byl přidán do společné sbírky.");
  } catch (error) {
    showStatus(error.message || "Citát se nepodařilo uložit.");
  } finally {
    submitButton.disabled = false;
  }
});

async function initialize() {
  if (!isSupabaseConfigured) {
    render();
    wordForm.querySelector('button[type="submit"]').disabled = true;
    quoteForm.querySelector('button[type="submit"]').disabled = true;
    showStatus(supabaseConfigMessage);
    return;
  }

  try {
    [words, quotes] = await Promise.all([
      apiRequest("words"),
      apiRequest("quotes"),
    ]);
    render();
    clearStatus();
  } catch (error) {
    showStatus(`Sbírku se nepodařilo načíst: ${error.message}`);
    console.error("Nepodařilo se načíst sdílenou sbírku.", error);
  }
}

initialize();
