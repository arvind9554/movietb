(function () {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const VOICE_LANGUAGE_STORAGE_KEY = 'movietb_voice_lang';
  const VOICE_LANGUAGES = [
    { code: 'en-IN', label: 'EN', title: 'English (India)' },
    { code: 'hi-IN', label: 'HI', title: 'Hindi (India)' }
  ];

  function getVoiceLanguage() {
    try {
      const savedLanguage = localStorage.getItem(VOICE_LANGUAGE_STORAGE_KEY);
      if (VOICE_LANGUAGES.some((language) => language.code === savedLanguage)) {
        return savedLanguage;
      }
      saveVoiceLanguage('en-IN');
      return 'en-IN';
    } catch (error) {
      return 'en-IN';
    }
  }

  function saveVoiceLanguage(language) {
    try {
      localStorage.setItem(VOICE_LANGUAGE_STORAGE_KEY, language);
    } catch (error) {
      // The selected language still applies for this page when storage is unavailable.
    }
  }

  function redirectToSearch(query) {
    const cleanQuery = String(query || '').trim().replace(/\s+/g, ' ');
    if (cleanQuery) {
      window.location.href = `search.html?q=${encodeURIComponent(cleanQuery)}`;
    }
  }

  function createSearchBox() {
    const box = document.createElement('div');
    box.className = 'search-box';
    box.dataset.voiceSearchCreated = 'true';

    const input = document.createElement('input');
    input.type = 'search';
    input.id = 'search-input';
    input.placeholder = 'Search movies, trailers...';
    input.setAttribute('aria-label', 'Search movies and trailers');

    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'search-btn';
    button.textContent = 'Search';
    button.addEventListener('click', () => redirectToSearch(input.value));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        redirectToSearch(input.value);
      }
    });

    box.append(input, button);
    return box;
  }

  function ensureSearchBox(navbar) {
    if (navbar.querySelector('.search-box')) return;
    const searchBox = createSearchBox();
    const navLinks = navbar.querySelector('.nav-links');
    navbar.insertBefore(searchBox, navLinks || null);
  }

  function addVoiceButton(searchBox) {
    if (searchBox.querySelector('.voice-search-button')) return;

    const input = searchBox.querySelector('#search-input, input[type="search"], input[type="text"]');
    const searchButton = searchBox.querySelector('#search-btn, button');
    if (!input || !searchButton) return;

    input.setAttribute('aria-label', input.getAttribute('aria-label') || 'Search movies and trailers');
    if (!Recognition) return;

    const voiceButton = document.createElement('button');
    voiceButton.type = 'button';
    voiceButton.className = 'voice-search-button';
    voiceButton.setAttribute('aria-label', 'Search by voice');
    voiceButton.setAttribute('aria-pressed', 'false');
    voiceButton.title = 'Search by voice (Hindi or English)';
    voiceButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v4m-4 0h8"/></svg>';

    const languageSelector = document.createElement('div');
    languageSelector.className = 'voice-language-selector';
    languageSelector.setAttribute('role', 'group');
    languageSelector.setAttribute('aria-label', 'Voice search language');

    let selectedLanguage = getVoiceLanguage();
    const languageButtons = VOICE_LANGUAGES.map((language) => {
      const languageButton = document.createElement('button');
      languageButton.type = 'button';
      languageButton.className = 'voice-language-option';
      languageButton.dataset.language = language.code;
      languageButton.textContent = language.label;
      languageButton.title = language.title;
      languageButton.setAttribute('aria-label', language.title);
      languageButton.setAttribute('aria-pressed', language.code === selectedLanguage ? 'true' : 'false');
      languageButton.addEventListener('click', () => {
        selectedLanguage = language.code;
        saveVoiceLanguage(selectedLanguage);
        updateLanguageButtons();
      });
      languageSelector.appendChild(languageButton);
      return languageButton;
    });

    function updateLanguageButtons() {
      languageButtons.forEach((languageButton) => {
        const isSelected = languageButton.dataset.language === selectedLanguage;
        languageButton.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        languageButton.disabled = Boolean(recognition);
      });
    }

    const status = document.createElement('span');
    status.className = 'voice-search-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.hidden = true;

    searchBox.insertBefore(voiceButton, searchButton);
    searchBox.insertBefore(languageSelector, searchButton);
    searchBox.insertBefore(status, searchButton);

    let recognition = null;
    let errorTimeout = null;

    function setListening(isListening) {
      if (isListening) window.clearTimeout(errorTimeout);
      searchBox.classList.toggle('voice-search-listening', isListening);
      voiceButton.setAttribute('aria-pressed', isListening ? 'true' : 'false');
      voiceButton.setAttribute('aria-label', isListening ? 'Stop voice search' : 'Search by voice');
      status.hidden = !isListening;
      status.textContent = isListening ? 'Listening…' : '';
      updateLanguageButtons();
    }

    function showError(message) {
      status.textContent = message;
      status.hidden = false;
      window.clearTimeout(errorTimeout);
      errorTimeout = window.setTimeout(() => {
        status.hidden = true;
        status.textContent = '';
      }, 3000);
    }

    voiceButton.addEventListener('click', () => {
      if (recognition) {
        recognition.stop();
        return;
      }

      try {
        recognition = new Recognition();
        recognition.lang = selectedLanguage;
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;
        recognition.onstart = () => setListening(true);
        recognition.onend = () => {
          recognition = null;
          setListening(false);
        };
        recognition.onerror = (event) => {
          recognition = null;
          setListening(false);
          if (event.error !== 'aborted') {
            showError(event.error === 'not-allowed' ? 'Microphone access blocked' : 'Voice search unavailable');
          }
        };
        recognition.onresult = (event) => {
          const transcript = event.results && event.results[0] && event.results[0][0]
            ? event.results[0][0].transcript.trim()
            : '';
          if (!transcript) {
            showError('No speech detected');
            return;
          }

          input.value = transcript;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          redirectToSearch(transcript);
        };
        recognition.start();
      } catch {
        recognition = null;
        setListening(false);
        showError('Voice search unavailable');
      }
    });
  }

  function mountVoiceSearch() {
    document.querySelectorAll('.navbar').forEach(ensureSearchBox);
    document.querySelectorAll('.navbar .search-box').forEach(addVoiceButton);
  }

  mountVoiceSearch();
  new MutationObserver(mountVoiceSearch).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
  document.addEventListener('DOMContentLoaded', mountVoiceSearch, { once: true });
})();
