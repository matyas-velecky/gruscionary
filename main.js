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

const WORDS_STORAGE_KEY = "gruscionary.words";
const QUOTES_STORAGE_KEY = "gruscionary.quotes";

function loadCollection(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function saveCollection(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

let words = loadCollection(WORDS_STORAGE_KEY);
let quotes = loadCollection(QUOTES_STORAGE_KEY);

function showStatus(message) {
  statusMessage.textContent = message;
}

function clearStatus() {
  statusMessage.textContent = "";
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
    words = [word, ...words];
    saveCollection(WORDS_STORAGE_KEY, words);
    wordForm.reset();
    fileName.textContent = "Není vybrán žádný soubor";
    render();
    showStatus("Slovo bylo přidáno do vašeho místního slovníčku.");
  } catch (error) {
    showStatus(error.message || "Slovo se nepodařilo uložit.");
  } finally {
    submitButton.disabled = false;
  }
});

quoteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  clearStatus();

  const quote = {
    id: crypto.randomUUID(),
    text: quoteForm.elements.quote.value.trim(),
    author: quoteForm.elements.author.value.trim(),
  };
  quotes = [quote, ...quotes];
  saveCollection(QUOTES_STORAGE_KEY, quotes);
  quoteForm.reset();
  render();
  showStatus("Citát byl přidán do vašeho místního seznamu.");
});

render();
