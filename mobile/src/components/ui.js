import React from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { colors, styles } from '../theme/colors';

export function Card({ title, children, style }) {
  return <View style={[styles.card, style]}>
    {title && <Text accessibilityRole="header" style={styles.subheading}>{title}</Text>}{children}
  </View>;
}

export function Button({ title, onPress, secondary = false, disabled = false, selected }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && { opacity: disabled ? .48 : .8 }]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text>
  </Pressable>;
}

export function Field({ label, ...props }) {
  return <View style={{ gap: 5, minWidth: 0 }}>
    <Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} autoCorrect={false} style={styles.field} {...props} />
  </View>;
}

export function Options({ items, value, onChange }) {
  return <View style={styles.row}>{items.map(([key, label]) =>
    <Button key={key} title={label} secondary={value !== key} selected={value === key} onPress={() => onChange(key)} />)}</View>;
}

export const languages = [['mr', 'मराठी'], ['hi', 'हिन्दी'], ['en', 'English']];
export function Feedback({ error, notice, busy }) {
  return <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
    {busy && <ActivityIndicator color={colors.blue} accessibilityLabel="Working" />}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {notice ? <Text style={styles.success}>{notice}</Text> : null}
  </View>;
}

const labels = {
  SCHEDULED: 'Scheduled', TURN_STARTED: 'Turn started', WATER_RELEASED: 'Release reported',
  HANDOVER_PENDING: 'Released · receipt pending', RECEIVED_CONFIRMED: 'Receipt confirmed',
  NOT_RECEIVED: 'Water did not arrive', DELAYED: 'Delayed · coordinator notified', BLOCKED: 'Reported blocked',
  DISPUTED: 'Disputed', CANCELLED: 'Cancelled', OPEN: 'Open', ESCALATED: 'Escalated', RESOLVED: 'Incident resolved',
};
export function Status({ value }) {
  const color = ['RECEIVED_CONFIRMED','RESOLVED'].includes(value) ? colors.green :
    ['NOT_RECEIVED','DELAYED','BLOCKED','DISPUTED','ESCALATED','OPEN'].includes(value) ? colors.amber : colors.blue;
  return <View style={styles.badge}><Text style={[styles.label, { color }]}>{labels[value] ?? value}</Text></View>;
}

export function dateTime(value, locale = 'en-IN') {
  if (!value) return '—';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value));
}
