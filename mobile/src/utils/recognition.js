import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

export function useRecognition(events) {
  useSpeechRecognitionEvent('audiostart', events.listen);
  useSpeechRecognitionEvent('result', (event) => events.result(event.results[0]?.transcript ?? '', event.isFinal));
  useSpeechRecognitionEvent('end', events.end);
  useSpeechRecognitionEvent('error', (event) => events.error(event.error));
  return {
    async start(lang) {
      const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!result.granted) throw new Error('Allow microphone and speech recognition permissions.');
      ExpoSpeechRecognitionModule.start({ lang, interimResults: true, continuous: false });
    },
    stop: () => ExpoSpeechRecognitionModule.stop(),
    abort: () => ExpoSpeechRecognitionModule.abort(),
  };
}
