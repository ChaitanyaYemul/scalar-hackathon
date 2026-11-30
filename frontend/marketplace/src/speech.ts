import { api } from './api'

type Result = { isFinal: boolean; 0: { transcript: string } }
type BrowserRecognition = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number
  onaudiostart?: () => void
  onresult?: (event: { results: ArrayLike<Result>; resultIndex: number }) => void
  onerror?: (event: { error: string }) => void
  onend?: () => void
  start(): void; stop(): void; abort(): void
}
declare global {
  interface Window {
    SpeechRecognition?: new () => BrowserRecognition
    webkitSpeechRecognition?: new () => BrowserRecognition
  }
}

export class SpeechFailure extends Error {
  constructor(message: string, public readonly offerCloudRecording = false) { super(message) }
}

export async function listenBrowser(language: string, onAudio: () => void, onWords: (words: string) => void, signal: AbortSignal) {
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
  if (!window.isSecureContext) throw new SpeechFailure('Use HTTPS or open this app on localhost to enable the microphone.')
  if (!Recognition) throw new SpeechFailure('This browser cannot transcribe voice. Try Chrome, use cloud recording if enabled, or type below.', true)
  return await new Promise<string>((resolve, reject) => {
    const recognition = new Recognition()
    let settled = false
    const finish = (text?: string, error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      recognition.abort()
      if (error) reject(error)
      else resolve(text ?? '')
    }
    const cancel = () => finish()
    const timer = window.setTimeout(() => finish(undefined, new SpeechFailure('No words came through. Check your mic and speaking language, then try again.', true)), 16000)
    signal.addEventListener('abort', cancel, { once: true })
    recognition.lang = language
    recognition.interimResults = true
    recognition.continuous = false
    recognition.maxAlternatives = 1
    recognition.onaudiostart = onAudio
    recognition.onresult = ({ results, resultIndex }) => {
      const changed = Array.from(results).slice(resultIndex)
      const final = changed.filter(result => result.isFinal)
      const transcript = (final.length ? final : changed).map(result => result[0]?.transcript ?? '').join(' ').trim()
      if (transcript) {
        onAudio()
        onWords(transcript)
        if (final.length) finish(transcript)
      }
    }
    recognition.onerror = ({ error }) => {
      const messages: Record<string, string> = {
        'not-allowed': 'The browser blocked microphone access. Allow it in site permissions and retry.',
        'audio-capture': 'The browser could not open a microphone. Check your input device.',
        'no-speech': 'No words came through. Try again, or type your request.',
        'language-not-supported': 'This browser cannot recognize the selected language. Try another speaking language.',
      }
      finish(undefined, new SpeechFailure(messages[error] ?? 'The browser speech service is unavailable. Try a cloud recording if enabled, or type your request.',
        !['not-allowed', 'audio-capture'].includes(error)))
    }
    recognition.onend = () => finish(undefined, new SpeechFailure('No complete transcript came through. Try again, or type your request.', true))
    try { recognition.start() } catch { finish(undefined, new SpeechFailure('The browser could not start the microphone.', true)) }
  })
}

export async function recordCloud(onAudio: () => void, signal: AbortSignal, stop: AbortSignal) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new SpeechFailure('Recording needs a supported browser and HTTPS or localhost.')
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  if (signal.aborted || stop.aborted) {
    stream.getTracks().forEach(track => track.stop())
    return ''
  }
  try {
    const recording = await new Promise<Blob>((resolve, reject) => {
      const recorder = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      const end = () => { if (recorder.state !== 'inactive') recorder.stop() }
      const timer = window.setTimeout(end, 15000)
      const cleanup = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', end)
        stop.removeEventListener('abort', end)
      }
      signal.addEventListener('abort', end, { once: true })
      stop.addEventListener('abort', end, { once: true })
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => { cleanup(); reject(new SpeechFailure('Could not record this message.')) }
      recorder.onstop = () => {
        cleanup()
        resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }))
      }
      try { recorder.start() } catch (error) { cleanup(); reject(error); return }
      onAudio()
    })
    if (signal.aborted) return ''
    const response = await api<{ text: string }>('/transcribe', 'POST', recording)
    return response.text
  } finally {
    stream.getTracks().forEach(track => track.stop())
  }
}

export async function speak(message: string, language: string) {
  if (!window.speechSynthesis) return false
  const engine = window.speechSynthesis
  return await new Promise<boolean>(resolve => {
    const utterance = new SpeechSynthesisUtterance(message)
    utterance.lang = language
    const voice = engine.getVoices().find(item => item.lang.toLowerCase().startsWith(language.slice(0, 2)))
    if (voice) utterance.voice = voice
    const limit = Math.min(65000, Math.max(18000, message.trim().split(/\s+/).length * 550 + 5000))
    const timer = window.setTimeout(() => { engine.cancel(); resolve(false) }, limit)
    utterance.onend = () => { clearTimeout(timer); resolve(true) }
    utterance.onerror = () => { clearTimeout(timer); resolve(false) }
    engine.speak(utterance)
  })
}
