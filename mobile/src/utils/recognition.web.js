import { useRef } from 'react';

export function useRecognition(events) {
  const controller = useRef(null);
  return {
    start(lang) {
      if (!window.isSecureContext) throw new Error('Open PaaniBaari over HTTPS to use your microphone.');
      const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
      if (!Recognition) throw new Error('Speech recognition is unavailable in this browser. Try desktop Chrome or the native app.');
      const recognition = new Recognition();
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.onaudiostart = events.listen;
      recognition.onerror = ({ error }) => events.error(error);
      recognition.onresult = ({ results, resultIndex }) => {
        const changed = Array.from(results).slice(resultIndex);
        const finals = changed.filter(result => result.isFinal);
        const transcript = (finals.length ? finals : changed)
          .map(result => result[0]?.transcript?.trim())
          .filter(Boolean)
          .join(' ');
        if (!transcript) return;
        events.listen();
        events.result(transcript, finals.length > 0);
      };
      recognition.onend = () => {
        if (controller.current !== recognition) return;
        controller.current = null;
        events.end();
      };
      controller.current = recognition;
      recognition.start();
    },
    stop: () => controller.current?.stop(),
    abort: () => {
      const recognition = controller.current;
      controller.current = null;
      if (recognition) {
        recognition.onaudiostart = recognition.onerror = recognition.onresult = recognition.onend = null;
        recognition.abort();
      }
    },
  };
}
