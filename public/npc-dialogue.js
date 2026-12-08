export function createNpcDialogue({caption}) {
  const synthesis = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  const language = 'en-US';
  let enabled = true, unlocked = false, volume = .35;
  let activeVoice, hideTimer;

  function stopVoice() {
    if (!activeVoice) return;
    activeVoice = null;
    synthesis.cancel();
  }

  function stop() {
    clearTimeout(hideTimer);
    caption.hidden = true;
    caption.textContent = '';
    stopVoice();
  }

  function speak(line, speaker) {
    const words = line.trim();
    if (!words) return;
    clearTimeout(hideTimer);
    caption.hidden = false;
    caption.textContent = speaker ? speaker + ': ' + words : words;
    const duration = Math.min(9_000, Math.max(3_500, words.split(/\s+/).length * 450));
    hideTimer = setTimeout(stop, duration);
    stopVoice();
    if (!synthesis || !Utterance || !enabled || !volume ||
        !(unlocked || navigator.userActivation?.hasBeenActive)) return;

    try {
      const utterance = new Utterance(words);
      utterance.lang = language;
      utterance.volume = volume;
      utterance.rate = .95;
      const localVoices = synthesis.getVoices().filter(voice => voice.localService);
      const preferredVoice = localVoices.find(voice => voice.lang === language) ||
        localVoices.find(voice => /^en(?:-|$)/i.test(voice.lang));
      if (preferredVoice) utterance.voice = preferredVoice;
      utterance.onend = utterance.onerror = () => {
        if (activeVoice === utterance) activeVoice = null;
      };
      activeVoice = utterance;
      synthesis.speak(utterance);
    } catch {
      activeVoice = null;
    }
  }

  return {
    speak,
    stop,
    unlock() { unlocked = true; },
    setEnabled(value) {
      enabled = Boolean(value);
      if (!enabled) stopVoice();
    },
    setVolume(value) {
      volume = Math.max(0, Math.min(1, value));
      if (!volume) stopVoice();
    }
  };
}
