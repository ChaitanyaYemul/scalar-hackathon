import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { api } from '../api/client';
import { Button, Card, Feedback, Field, Options, languages } from '../components/ui';
import { choosePhoto } from '../utils/imagePicker';
import { styles } from '../theme/colors';

export function Profile({ user, onUpdate }) {
  const [details, setDetails] = useState({ name: user.name, phone: user.phone, age: String(user.age), language: user.language });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const update = (field, value) => setDetails((current) => ({ ...current, [field]: value }));
  const save = async (endpoint, method, data) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const body = await data();
      if (!body) return;
      onUpdate(await api(endpoint, { method, body }));
      setNotice('Profile saved.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  };
  return <Card title="Your profile">
    <View style={styles.row}>
      {!!user.photo && <Image accessible accessibilityLabel="Your profile photo" source={{ uri: user.photo }} style={styles.avatar} />}
      <Text style={styles.text}>{user.email}</Text>
    </View>
    <Text style={styles.muted}>{user.phone_verified_at ? 'Phone ownership verified for calls.' : 'An administrator must verify phone ownership before calls are enabled.'}</Text>
    <Field label="Name" value={details.name} onChangeText={(value) => update('name',value)} />
    <Field label="Phone with country code" keyboardType="phone-pad" value={details.phone} onChangeText={(value) => update('phone',value)} />
    <Field label="Age" keyboardType="number-pad" value={details.age} onChangeText={(value) => update('age',value)} />
    <Options items={languages} value={details.language} onChange={(value) => update('language',value)} />
    <Button title="Save profile" disabled={busy} onPress={() => save('/profile','PATCH',() => ({ ...details, age: Number(details.age) }))} />
    <View style={styles.row}>{['camera','gallery'].map((source) => <Button key={source} title={'Photo from ' + source} secondary disabled={busy}
      onPress={() => save('/profile/photo','POST',async () => { const photo = await choosePhoto(source); return photo && { photo }; })} />)}</View>
    <Feedback {...{ busy, notice, error }} />
  </Card>;
}
