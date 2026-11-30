type SpeechResult = {
  isFinal: boolean
  0: { transcript: string }
}

type SpeechResultEvent = {
  resultIndex: number
  results: ArrayLike<SpeechResult>
}

export type Recognition = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onaudiostart: (() => void) | null
  onresult: ((event: SpeechResultEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}

declare global {
  interface Window {
    SpeechRecognition?: new () => Recognition
    webkitSpeechRecognition?: new () => Recognition
  }
}

export function microphoneError(code: string): string {
  switch (code) {
    case 'not-allowed':
      return 'Microphone access is blocked. Allow it for this site in your browser, check Windows microphone privacy settings, then tap to speak again.'
    case 'audio-capture':
      return 'The browser could not open a microphone. Connect one and check your browser’s selected microphone, then try again.'
    case 'network':
    case 'service-not-allowed':
      return 'The browser could not use its speech recognition service. Check your internet connection and try this page in desktop Google Chrome if the error continues.'
    case 'language-not-supported':
    case 'language-unavailable':
      return 'This browser cannot recognize the selected language. Choose another microphone language below and speak in that language.'
    case 'no-speech':
      return 'No speech was detected. Tap to speak, wait for “Listening…”, then try again.'
    default:
      return 'Speech recognition stopped. Tap to speak to try again.'
  }
}
