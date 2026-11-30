import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StatusBar, Text, useWindowDimensions, View } from 'react-native';
import { api, handleExpiration, session } from './src/api/client';
import { Button, Feedback } from './src/components/ui';
import { Account } from './src/screens/Account';
import { Farmer } from './src/screens/Farmer';
import { Operations } from './src/screens/Operations';
import { Profile } from './src/screens/Profile';
import { styles } from './src/theme/colors';

export default function App() {
  const { width } = useWindowDimensions();
  const [user, setUser] = useState(null);
  const [profile, showProfile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let current = true;
    const unsubscribe = handleExpiration(() => { setUser(null); showProfile(false); setNotice('Sign in again to continue.'); });
    void (async () => {
      try {
        if (await session()) {
          const restored = await api('/auth/me');
          if (current) setUser(restored);
        }
      } catch (error) { if (current && error.code !== 'SESSION_EXPIRED') setNotice(error.message); }
      finally { if (current) setLoading(false); }
    })();
    return () => { current = false; unsubscribe(); };
  }, []);
  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }); }
    catch (error) { setNotice(error.message); return; }
    await session('');
    showProfile(false); setUser(null); setNotice('');
  };
  return <View style={styles.page}>
    <StatusBar barStyle="light-content" backgroundColor="#060914" />
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 185, backgroundColor: '#102644', borderBottomLeftRadius: width / 3 }} />
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
      <View style={[styles.shell,{ paddingHorizontal: width <= 390 ? 12 : 20 }]}>
        <View style={styles.header}>
          <View style={styles.row}>
            <Image source={require('./assets/icon.png')} style={{ width: 41, height: 41, borderRadius: 12 }} />
            <Text accessibilityRole="header" style={styles.brand}>PaaniBaari</Text>
          </View>
          {user && <View style={styles.row}>
            <Button title={profile ? 'Back to dashboard' : 'Profile'} secondary onPress={() => showProfile(!profile)} />
            <Button title="Sign out" secondary onPress={logout} />
          </View>}
        </View>
        <Feedback busy={loading} error={notice} />
        {!loading && (!user ? <Account onLogin={(account) => { setNotice(''); setUser(account); }} /> :
          profile ? <Profile user={user} onUpdate={setUser} /> :
            user.role === 'FARMER' ? <Farmer user={user} /> : <Operations user={user} />)}
      </View>
    </ScrollView>
  </View>;
}
