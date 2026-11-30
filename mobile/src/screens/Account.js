import React, { useRef, useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';
import { api, localVerificationInbox, session } from '../api/client';
import { Button, Card, Feedback, Field, Options, languages } from '../components/ui';
import { choosePhoto } from '../utils/imagePicker';
import { styles } from '../theme/colors';

const titles = { login: 'Sign in', signup: 'Create account', verify: 'Verify email', forgot: 'Forgot password', reset: 'Set a new password' };

export function Account({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [fields, setFields] = useState({ email: '', password: '', name: '', phone: '+91', age: '', language: 'mr', photo: '', code: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = useRef(false);
  const change = (key, value) => setFields((current) => ({ ...current, [key]: value }));
  const go = (next) => { setMode(next); change('code', ''); setError(''); setNotice(''); };
  const run = async (task) => {
    if (active.current) return;
    active.current = true; setBusy(true); setError(''); setNotice('');
    try { await task(); } catch (failure) { setError(failure.message); }
    finally { active.current = false; setBusy(false); }
  };
  const send = (path, data) => api('/auth/' + path, { method: 'POST', body: data, anonymous: true });
  const submit = () => run(async () => {
    const { email, password, code, age, ...rest } = fields;
    if (mode === 'login') {
      try {
        const response = await send('login', { email, password });
        await session(response.token);
        onLogin(response.user);
      } catch (failure) {
        if (failure.code !== 'EMAIL_UNVERIFIED') throw failure;
        go('verify');
        setNotice(localVerificationInbox ? 'Use the latest code in the local inbox or request a new one.' : 'Use the code sent to your email or request a new one.');
      }
    } else if (mode === 'signup') {
      if (!fields.photo) throw new Error('Take or select your profile photo.');
      await send('signup', { email, password, age: Number(age), ...rest });
      go('verify');
      setNotice(localVerificationInbox ? 'Enter the six-digit code from the local inbox.' : 'Enter the six-digit code sent to your email.');
    } else if (mode === 'verify') {
      await send('verify-email', { email, password, code });
      go('login');
      setNotice('Email verified. You can sign in.');
    } else if (mode === 'forgot') {
      await send('forgot-password', { email });
      go('reset');
      change('password', '');
      setNotice(localVerificationInbox ? 'If this email has a verified account, its code will appear in the local inbox.' : 'If this email has a verified account, a code has been sent.');
    } else {
      await send('reset-password', { email, password, code });
      go('login');
      setNotice('Password updated. Sign in with your new password.');
    }
  });
  const photo = (source) => run(async () => { const value = await choosePhoto(source); if (value) change('photo', value); });
  return <Card style={{ maxWidth: 510, width: '100%', alignSelf: 'center' }}>
    <Text accessibilityRole="header" style={styles.heading}>{titles[mode]}</Text>
    <Text style={styles.muted}>Check your irrigation turn and confirm when water reaches your field.</Text>
    {mode === 'signup' && <>
      <Field label="Full name" value={fields.name} onChangeText={(value) => change('name', value)} />
      <Field label="Phone with country code" keyboardType="phone-pad" value={fields.phone} onChangeText={(value) => change('phone', value)} />
      <Field label="Age" keyboardType="number-pad" value={fields.age} onChangeText={(value) => change('age', value)} />
      <Text style={styles.label}>Preferred language</Text>
      <Options items={languages} value={fields.language} onChange={(value) => change('language', value)} />
      <Text style={styles.label}>Profile photo (required)</Text>
      <View style={styles.row}>
        {!!fields.photo && <Image accessible accessibilityLabel="Selected profile photo" source={{ uri: fields.photo }} style={styles.avatar} />}
        <Button title="Camera" onPress={() => photo('camera')} disabled={busy} secondary />
        <Button title="Gallery" onPress={() => photo('gallery')} disabled={busy} secondary />
      </View>
    </>}
    <Field label="Email" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={fields.email} onChangeText={(value) => change('email', value)} />
    {localVerificationInbox && ['signup','verify','forgot','reset'].includes(mode) && <>
      <Text style={styles.muted}>This local app delivers codes to the local inbox. Use the newest message addressed to your signup email.</Text>
      <Button title="Open local inbox" secondary onPress={() => {
        void Linking.openURL(localVerificationInbox).catch(() => setError('Could not open the inbox. Visit http://localhost:54324.'));
      }} />
    </>}
    {(mode === 'verify' || mode === 'reset') && <Field label="Six-digit code" keyboardType="number-pad" value={fields.code}
      maxLength={6} onChangeText={(value) => change('code', value)} />}
    {mode !== 'forgot' && <Field label={mode === 'reset' ? 'New password' : 'Password'} secureTextEntry autoCapitalize="none"
      value={fields.password} onChangeText={(value) => change('password', value)} />}
    <Feedback {...{ error, notice, busy }} />
    <Button title={mode === 'forgot' ? 'Send reset code' : titles[mode]} onPress={submit} disabled={busy} />
    <View style={styles.row}>
      {mode === 'login' ? <>
        <Button title="Create account" onPress={() => go('signup')} secondary />
        <Button title="Forgot password" onPress={() => go('forgot')} secondary />
        <Button title="Verify email" onPress={() => go('verify')} secondary />
      </> : <Button title="Back to sign in" onPress={() => go('login')} secondary disabled={busy} />}
      {mode === 'verify' && <Button title="Resend code" secondary disabled={busy} onPress={() => run(async () => {
        await send('resend-code', { email: fields.email });
        setNotice(localVerificationInbox ? 'Refresh the local inbox and use the newest code. Resends are limited to one per minute.' : 'If eligible, a new code has been sent.');
      })} />}
    </View>
  </Card>;
}
