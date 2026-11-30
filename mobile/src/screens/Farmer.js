import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '../api/client';
import { Button, Card, Feedback, Options, Status, dateTime } from '../components/ui';
import { VoiceButton } from '../components/VoiceButton';
import { styles } from '../theme/colors';

const words = {
  en: { title: 'Your irrigation', status: 'Water status', turn: 'Scheduled turn', empty: 'Your coordinator has not scheduled a turn for you.', history: 'Handover history', released: 'Release reported', received: 'Receipt confirmed', reports: 'Updates', instructions: 'Ask when your turn starts, or say whether water reached your field.' },
  hi: { title: 'आपकी सिंचाई', status: 'पानी की स्थिति', turn: 'तय बारी', empty: 'समन्वयक ने अभी आपकी बारी तय नहीं की है।', history: 'पानी हस्तांतरण का इतिहास', released: 'पानी छोड़ने की सूचना', received: 'पानी मिलने की पुष्टि', reports: 'सूचनाएँ', instructions: 'अपनी बारी पूछें या बताएं कि खेत तक पानी पहुँचा या नहीं।' },
  mr: { title: 'तुमची सिंचन पाळी', status: 'पाण्याची स्थिती', turn: 'ठरलेली पाळी', empty: 'समन्वयकाने अजून तुमची पाळी ठरवली नाही.', history: 'पाणी हस्तांतरणाचा इतिहास', released: 'पाणी सोडल्याची नोंद', received: 'पाणी मिळाल्याची पुष्टी', reports: 'सूचना', instructions: 'तुमची पाळी विचारा किंवा शेतात पाणी पोहोचले का ते सांगा.' },
};
const notificationLabels = {
  HANDOVER_PENDING: 'Your neighbor reported a release. Report whether the water reached you.',
  REQUEST_FLOW_REPORT: 'Your neighbor reported no receipt. Tell us whether water is still flowing.',
  RECHECK_RECEIPT: 'Please check again whether water reached your field.',
  HANDOVER_CONFIRMED: 'Your neighbor confirmed receipt.',
};
export function Farmer({ user }) {
  const [data, setData] = useState(null);
  const [targetId, setTarget] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const language = user.language ?? 'en';
  const labels = words[language] ?? words.en;
  const locale = language + '-IN';
  const load = useCallback(async () => {
    try { setError(''); setData(await api('/farmer/dashboard')); }
    catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const incoming = data?.history.find(item => item.to_farmer === user.id && !item.received_at);
  const selected = data?.history.find((item) => item.id === targetId) ?? incoming ?? data?.history[0];
  const handoffOptions = data?.history.filter((item) => !item.received_at).slice(0, 5) ?? [];
  return <>
    <Text style={styles.heading} accessibilityRole="header">{labels.title}</Text>
    <Feedback error={error} busy={loading} />
    <Card title={labels.status}>
      {selected && <Status value={selected.status} />}
      <Text style={styles.text}>{data?.current ? labels.turn + ' · ' + dateTime(data.current.starts_at, locale) : labels.empty}</Text>
      {!!selected?.from_name && <Text style={styles.muted}>{selected.from_name} → {selected.to_name}</Text>}
      {selected?.released_at && <Text style={styles.muted}>{labels.released} · {dateTime(selected.released_at, locale)}</Text>}
      {selected?.received_at && <Text style={styles.muted}>{labels.received} · {dateTime(selected.received_at, locale)}</Text>}
      <Button title="Refresh" secondary onPress={load} />
    </Card>
    <Text style={styles.muted}>{labels.instructions}</Text>
    {handoffOptions.length > 1 && <Options
      items={[['', 'Choose automatically'], ...handoffOptions.map((item) => [item.id, item.from_name + ' → ' + item.to_name])]}
      value={targetId} onChange={setTarget} />}
    <VoiceButton key={targetId} user={user} targetId={targetId || undefined} onSaved={() => { setTarget(''); void load(); }} />
    {!!data?.notifications.length && <Card title={labels.reports}>
      {data.notifications.map((item) => <View key={item.id} style={styles.separator}>
        <Text style={styles.text}>{notificationLabels[item.event] ?? item.event}</Text>
        <Text style={styles.muted}>{dateTime(item.created_at, locale)}</Text>
      </View>)}
    </Card>}
    <Card title={labels.history}>
      {!data?.history.length && <Text style={styles.muted}>No handovers recorded yet.</Text>}
      {data?.history.map((item) => <View key={item.id} style={styles.separator}>
        <Text style={styles.text}>{item.from_name} → {item.to_name}</Text>
        <Status value={item.status} />
        <Text style={styles.muted}>{labels.released} · {dateTime(item.released_at, locale)}</Text>
        {item.received_at && <Text style={styles.muted}>{labels.received} · {dateTime(item.received_at, locale)}</Text>}
      </View>)}
    </Card>
  </>;
}
