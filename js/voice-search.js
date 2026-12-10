(function () {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const VOICE_LANGUAGE_STORAGE_KEY = 'movietb_voice_lang';
  const VOICE_LANGUAGES = [
    { code: 'en-IN', label: 'EN', title: 'English (India)' },
    { code: 'hi-IN', label: 'HI', title: 'Hindi (India)' }
  ];
  const searchBoxStates = new WeakMap();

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
    const input = searchBox.querySelector('#search-input, input[type="search"], input[type="text"]');
    const searchButton = searchBox.querySelector('#search-btn, button');
    if (!input || !searchButton) return;

    input.setAttribute('aria-label', input.getAttribute('aria-label') || 'Search movies and trailers');
    if (!Recognition) {
      searchBox.querySelectorAll('.voice-search-button, .voice-language-selector, .voice-search-status')
        .forEach((control) => control.remove());
      searchBox.classList.remove('voice-search-listening');
      searchBoxStates.delete(searchBox);
      return;
    }

    let state = searchBoxStates.get(searchBox);
    if (!state) {
      state = {
        selectedLanguage: getVoiceLanguage(),
        recognition: null,
        errorTimeout: null
      };
      searchBoxStates.set(searchBox, state);
    }

    function updateLanguageButtons(selector) {
      selector.querySelectorAll('.voice-language-option').forEach((button) => {
        button.setAttribute(
          'aria-pressed',
          button.dataset.language === state.selectedLanguage ? 'true' : 'false'
        );
        button.disabled = false;
      });
    }

    function setListening(isListening) {
      if (isListening) window.clearTimeout(state.errorTimeout);
      searchBox.classList.toggle('voice-search-listening', isListening);
      const currentVoiceButton = searchBox.querySelector('.voice-search-button');
      const currentStatus = searchBox.querySelector('.voice-search-status');
      if (currentVoiceButton) {
        currentVoiceButton.setAttribute('aria-pressed', isListening ? 'true' : 'false');
        currentVoiceButton.setAttribute('aria-label', isListening ? 'Stop voice search' : 'Search by voice');
      }
      if (currentStatus) {
        currentStatus.hidden = !isListening;
        currentStatus.textContent = isListening ? 'Listening…' : '';
      }
      const currentSelector = searchBox.querySelector('.voice-language-selector');
      if (currentSelector) updateLanguageButtons(currentSelector);
    }

    function showError(message) {
      const currentStatus = searchBox.querySelector('.voice-search-status');
      if (!currentStatus) return;
      currentStatus.textContent = message;
      currentStatus.hidden = false;
      window.clearTimeout(state.errorTimeout);
      state.errorTimeout = window.setTimeout(() => {
        const status = searchBox.querySelector('.voice-search-status');
        if (status) {
          status.hidden = true;
          status.textContent = '';
        }
      }, 3000);
    }

    let voiceButton = searchBox.querySelector('.voice-search-button');
    if (!voiceButton) {
      voiceButton = document.createElement('button');
      voiceButton.type = 'button';
      voiceButton.className = 'voice-search-button';
      voiceButton.setAttribute('aria-label', 'Search by voice');
      voiceButton.setAttribute('aria-pressed', 'false');
      voiceButton.title = 'Search by voice (Hindi or English)';
      voiceButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v4m-4 0h8"/></svg>';
      searchBox.insertBefore(
        voiceButton,
        searchBox.querySelector('.voice-language-selector, .voice-search-status') || searchButton
      );
      voiceButton.addEventListener('click', () => {
        if (state.recognition) {
          state.recognition.stop();
          return;
        }

        try {
          const recognition = new Recognition();
          state.recognition = recognition;
          recognition.lang = state.selectedLanguage;
          recognition.interimResults = false;
          recognition.maxAlternatives = 1;
          recognition.onstart = () => setListening(true);
          recognition.onend = () => {
            if (state.recognition === recognition) state.recognition = null;
            setListening(false);
          };
          recognition.onerror = (event) => {
            if (state.recognition === recognition) state.recognition = null;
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
          state.recognition = null;
          setListening(false);
          showError('Voice search unavailable');
        }
      });
    }

    let languageSelector = searchBox.querySelector('.voice-language-selector');
    if (!languageSelector) {
      languageSelector = document.createElement('div');
      languageSelector.className = 'voice-language-selector';
      languageSelector.setAttribute('role', 'group');
      languageSelector.setAttribute('aria-label', 'Voice search language');
      VOICE_LANGUAGES.forEach((language) => {
        const languageButton = document.createElement('button');
        languageButton.type = 'button';
        languageButton.className = 'voice-language-option';
        languageButton.dataset.language = language.code;
        languageButton.textContent = language.label;
        languageButton.title = language.title;
        languageButton.setAttribute('aria-label', language.title);
        languageButton.addEventListener('click', () => {
          state.selectedLanguage = language.code;
          saveVoiceLanguage(state.selectedLanguage);
          if (state.recognition) state.recognition.lang = state.selectedLanguage;
          updateLanguageButtons(languageSelector);
        });
        languageSelector.appendChild(languageButton);
      });
      searchBox.insertBefore(
        languageSelector,
        searchBox.querySelector('.voice-search-status') || searchButton
      );
    }

    let status = searchBox.querySelector('.voice-search-status');
    if (!status) {
      status = document.createElement('span');
      status.className = 'voice-search-status';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      status.hidden = true;
      searchBox.insertBefore(status, searchButton);
    }

    updateLanguageButtons(languageSelector);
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
