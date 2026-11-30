import { Platform, StyleSheet } from 'react-native';

export const colors = {
  background: '#060914', surface: 'rgba(21, 33, 50, .84)', border: '#334960',
  text: '#F2F8FF', muted: '#B1C1D2', blue: '#7CD8FA', green: '#79DDB0',
  amber: '#FFD08D', danger: '#FFA8AD', ink: '#061721',
};
export const GLASS = {
  backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 22,
  ...(Platform.OS === 'web' ? { backdropFilter: 'blur(18px)' } : {}),
};
export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  shell: { width: '100%', maxWidth: 1080, alignSelf: 'center', padding: 16, gap: 16, paddingBottom: 48 },
  header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  brand: { color: colors.blue, fontWeight: '800', fontSize: 24 },
  heading: { color: colors.text, fontWeight: '800', fontSize: 27 },
  subheading: { color: colors.text, fontWeight: '700', fontSize: 19 },
  text: { color: colors.text, fontSize: 16, lineHeight: 23, flexShrink: 1 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21, flexShrink: 1 },
  label: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  card: { ...GLASS, minWidth: 0, padding: 18, gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  stack: { minWidth: 0, gap: 12 },
  field: { color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 12, minHeight: 48, padding: 12, fontSize: 16, minWidth: 0, width: '100%', backgroundColor: '#101A2A' },
  button: { backgroundColor: colors.blue, borderRadius: 12, minHeight: 46, paddingVertical: 10, paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center', maxWidth: '100%' },
  secondary: { backgroundColor: '#22364C' },
  buttonText: { fontSize: 15, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  secondaryText: { color: colors.text },
  error: { color: colors.danger, fontSize: 15 },
  success: { color: colors.green, fontSize: 15 },
  badge: { alignSelf: 'flex-start', borderRadius: 9, paddingVertical: 5, paddingHorizontal: 9, backgroundColor: '#23364A', maxWidth: '100%' },
  avatar: { width: 54, height: 54, borderRadius: 17 },
  separator: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, gap: 6 },
});
