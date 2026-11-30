import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import * as Speech from 'expo-speech';
import { Button, Card, Feedback, Field, Options, languages } from './ui';
import { useRecognition } from '../utils/recognition';
import { api } from '../api/client';
import { colors, styles } from '../theme/colors';

const locale = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
const labels = {
  en: { title: 'Voice assistant', tap: 'Tap to speak', stop: 'Finish speaking', wait: 'Opening microphone…', speaking: 'Playing reply…', readback: 'Say “yes” to save or “no” to cancel.' },
  hi: { title: 'आवाज़ से बताएं', tap: 'बोलने के लिए दबाएँ', stop: 'बोलना पूरा हुआ', wait: 'माइक्रोफ़ोन खुल रहा है…', speaking: 'जवाब चल रहा है…', readback: 'दर्ज करने के लिए “हाँ” और रद्द करने के लिए “नहीं” कहें।' },
  mr: { title: 'आवाजाने कळवा', tap: 'बोलण्यासाठी दाबा', stop: 'बोलून झाले', wait: 'मायक्रोफोन सुरू होत आहे…', speaking: 'उत्तर ऐका…', readback: 'नोंद करण्यासाठी “हो” आणि रद्द करण्यासाठी “नाही” म्हणा.' },
};
const failures = {
  'not-allowed': 'Allow microphone access for PaaniBaari and try again.',
  'audio-capture': 'Connect a microphone and select it in your device settings.',
  'network': 'The speech service is unavailable. Check your connection or try another supported browser.',
  'service-not-allowed': 'This browser could not use its speech service. Try desktop Chrome or the native app.',
  'language-not-supported': 'Choose another speaking language above.',
  'no-speech': 'No words were heard. Check your microphone and speaking language, then try again.',
};
const examples = { en: 'When is my turn?', hi: 'मेरी पारी कब है?', mr: 'माझी पाळी कधी आहे?' };

export function VoiceButton({ user, targetId, onSaved }) {
  const words = labels[user.language] ?? labels.en;
  const [state, setState] = useState('ready');
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState('');
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [speechLanguage, setSpeechLanguage] = useState(user.language);
  const [showTyping, setShowTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const partial = useRef('');
  const active = useRef(false);
  const alive = useRef(true);
  const timer = useRef(null);
  const fade = useRef(new Animated.Value(1)).current;
  const recognition = useRecognition({
    listen: () => { if (active.current) setState('listening'); },
    result: (transcript, final) => {
      if (!active.current || !transcript.trim()) return;
      partial.current = transcript;
      setHeard(transcript);
      if (final) {
        active.current = false;
        clearTimeout(timer.current);
        recognition.abort();
        void submit(transcript);
      }
    },
    error: (code) => {
      if (!active.current) return;
      active.current = false; clearTimeout(timer.current);
      setState('ready'); setError(failures[code] ?? 'Speech recognition stopped. Try again.');
      if (partial.current) {
        setTyped(partial.current);
        setShowTyping(true);
      }
    },
    end: () => {
      if (!active.current) return;
      active.current = false; clearTimeout(timer.current);
      setState('ready');
      if (partial.current) {
        setTyped(partial.current);
        setShowTyping(true);
        setError('The browser did not finish transcribing. You can edit the words below or speak again.');
      } else setError(failures['no-speech']);
    },
  });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false; active.current = false;
      clearTimeout(timer.current);
      recognition.abort();
      void Speech.stop();
    };
  }, []);
  useEffect(() => {
    if (state !== 'listening') return;
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(fade, { toValue: .65, duration: 700, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 700, useNativeDriver: true }),
    ]));
    animation.start();
    return () => { animation.stop(); fade.setValue(1); };
  }, [state, fade]);

  async function submit(transcript) {
    setState('sending'); setError('');
    try {
      const response = await api('/voice', { method: 'POST', body: {
        transcript, language: user.language, targetId, promptId: pending,
      } });
      if (!alive.current) return;
      setPending(response.promptId ?? null); setReply(response.message);
      const settle = () => { if (alive.current) { clearTimeout(timer.current); setState('ready'); } };
      setState('speaking');
      timer.current = setTimeout(settle, 12000);
      Speech.speak(response.message + (response.promptId ? ' ' + words.readback : ''), {
        language: locale[user.language], onDone: settle, onStopped: settle,
        onError: () => { settle(); if (alive.current) setError('Spoken playback is unavailable. Read the reply above.'); },
      });
      if (response.saved) onSaved();
    } catch (failure) {
      if (alive.current) { setState('ready'); setError(failure.message); }
    }
  }

  async function start() {
    if (active.current || state !== 'ready') return;
    active.current = true; partial.current = ''; setState('opening'); setHeard(''); setError('');
    if (!pending) setReply('');
    timer.current = setTimeout(() => {
      active.current = false; recognition.abort(); setState('ready');
      setError('No speech was completed. Check microphone permissions and try again.');
    }, 22000);
    try { await recognition.start(locale[speechLanguage]); }
    catch (failure) {
      if (!active.current) return;
      clearTimeout(timer.current); active.current = false;
      setState('ready'); setError(failure.message);
    }
  }
  const prompt = state === 'listening' ? words.stop : state === 'opening' ? words.wait : state === 'speaking' ? words.speaking : words.tap;
  return <Card title={words.title}>
    <Text style={styles.label}>Speaking language</Text>
    <Options items={languages} value={speechLanguage} onChange={(value) => {
      if (state === 'ready') setSpeechLanguage(value);
    }} />
    <Text style={styles.muted}>{examples[speechLanguage]}</Text>
    <Animated.View style={{ opacity: fade }}>
      <Pressable accessibilityRole="button" accessibilityLabel={prompt} disabled={!['ready','listening'].includes(state)}
        onPress={state === 'listening' ? recognition.stop : start}
        style={{ backgroundColor: colors.blue, minHeight: 70, borderRadius: 18, padding: 14, justifyContent: 'center', alignItems: 'center' }}>
        <Text style={[styles.buttonText, { fontSize: 19 }]}>{prompt}</Text>
      </Pressable>
    </Animated.View>
    <View accessibilityLiveRegion="polite" style={styles.stack}>
      {!!heard && <Text style={styles.muted}>Heard: {heard}</Text>}
      {!!reply && <Text style={styles.text}>{reply}</Text>}
      {!!pending && <Text style={styles.label}>{words.readback}</Text>}
      <Feedback error={error} busy={state === 'sending'} />
    </View>
    {state === 'ready' && <View style={styles.row}>
      <Button title="Check my turn" onPress={() => { setHeard(''); void submit(examples[speechLanguage]); }} disabled={!!pending} secondary />
      <Button title={showTyping ? 'Hide text input' : 'Type instead'} onPress={() => { setTyped(heard); setShowTyping(!showTyping); }} secondary />
    </View>}
    {showTyping && <View style={styles.stack}>
      <Field label="Command" value={typed} onChangeText={setTyped} maxLength={400} />
      <Button title="Send command" onPress={() => submit(typed.trim())} disabled={state !== 'ready' || !typed.trim()} />
    </View>}
    {!!pending && state === 'ready' && <View style={styles.row}>
      <Button title={user.language === 'mr' ? 'हो · नोंद करा' : user.language === 'hi' ? 'हाँ · दर्ज करें' : 'Yes · save'} onPress={() => submit('yes')} />
      <Button title={user.language === 'mr' ? 'नाही · रद्द करा' : user.language === 'hi' ? 'नहीं · रद्द करें' : 'No · cancel'} secondary onPress={() => submit('no')} />
    </View>}
  </Card>;
}
