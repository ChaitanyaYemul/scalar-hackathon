import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '../api/client';
import { Button, Card, dateTime, Feedback, Field, Options, Status } from '../components/ui';
import { styles } from '../theme/colors';

const roleChoices = [['FARMER', 'Farmer'], ['COORDINATOR', 'Coordinator'], ['ADMIN', 'Administrator']];
const emptySchedule = { farmerId: '', startsAt: '', endsAt: '' };
const statsLabels = {
  farmers: 'Farmers', activeFarmers: 'Active farmers', verified: 'Verified accounts', suspended: 'Suspended accounts',
  coordinators: 'Coordinators', groups: 'Irrigation groups', channels: 'Channels', turnsToday: 'Turns today',
  handoffsToday: 'Handovers today', pending: 'Pending receipts', delayed: 'Delayed handovers', openIncidents: 'Open incidents',
};
const write = (path, method, body) => api(path, { method, body });

function ReportList({ incidents, resolve, classify, busy }) {
  const [selected, setSelected] = useState('');
  const [remark, setRemark] = useState('');
  return <Card title="Delivery incidents">
    {!incidents.length && <Text style={styles.muted}>No incidents to review.</Text>}
    {incidents.map((item) => <View key={item.id} style={styles.separator}>
      <Status value={item.status} />
      <Text style={styles.text}>Release reported · {dateTime(item.water_handoffs?.released_at)}</Text>
      {!!item.resolution && <Text style={styles.muted}>{item.resolution}</Text>}
      {item.events.map((event) => <Text key={event.id} style={styles.muted}>{dateTime(event.created_at)} · {event.event.replaceAll('_', ' ')}</Text>)}
      {item.status !== 'RESOLVED' && (selected === item.id ? <>
        <Field label="How was the incident resolved?" value={remark} onChangeText={setRemark} />
        <View style={styles.row}>
          <Button title="Resolve incident" disabled={busy || remark.trim().length < 4} onPress={() => resolve(item.id, remark, () => setSelected(''))} />
          <Button title="Record blockage" secondary disabled={busy || remark.trim().length < 4} onPress={() => classify(item.id,'BLOCKED',remark,() => setSelected(''))} />
          <Button title="Record dispute" secondary disabled={busy || remark.trim().length < 4} onPress={() => classify(item.id,'DISPUTED',remark,() => setSelected(''))} />
        </View>
      </> : <Button title="Update incident" secondary onPress={() => { setRemark(''); setSelected(item.id); }} />)}
    </View>)}
  </Card>;
}

export function Operations({ user }) {
  const administrator = user.role === 'ADMIN';
  const [tab, setTab] = useState(administrator ? 'overview' : 'channels');
  const [groups, setGroups] = useState([]);
  const [details, setDetails] = useState(null);
  const [groupId, setGroupId] = useState('');
  const [channelId, setChannelId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [coordinatorId, setCoordinatorId] = useState('');
  const [channelName, setChannelName] = useState('');
  const [email, setEmail] = useState('');
  const [schedule, setSchedule] = useState(emptySchedule);
  const [editId, setEditId] = useState('');
  const [turns, setTurns] = useState([]);
  const [handoffs, setHandoffs] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [stats, setStats] = useState({});
  const [people, setPeople] = useState([]);
  const [audit, setAudit] = useState([]);
  const [filter, setFilter] = useState({ q: '', role: '', verified: '', status: '' });
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const run = useCallback(async (fn) => {
    if (active.current) return;
    active.current = true; setBusy(true); setError(''); setNotice('');
    try { await fn(); } catch (failure) { setError(failure.message); }
    finally { active.current = false; setBusy(false); }
  }, []);
  const reloadChannels = async () => {
    const [nextGroups, schedules] = await Promise.all([api('/groups'), api('/schedules')]);
    setGroups(nextGroups); setTurns(schedules);
    if (groupId) setDetails(await api('/groups/' + groupId));
  };
  const load = async (selectedTab, nextPage = page) => {
    if (selectedTab === 'channels') await reloadChannels();
    if (selectedTab === 'monitor') setHandoffs(await api('/handoffs'));
    if (selectedTab === 'incidents') setIncidents(await api('/incidents'));
    if (selectedTab === 'overview') setStats(await api('/admin/stats'));
    if (selectedTab === 'audit') setAudit(await api('/admin/audit-logs'));
    if (selectedTab === 'users') {
      const search = new URLSearchParams({ ...filter, page: String(nextPage) });
      setPeople(await api('/admin/users?' + search.toString())); setPage(nextPage);
    }
  };
  useEffect(() => { void run(() => load(tab)); }, [tab]);
  const refresh = () => run(() => load(tab));
  const mutate = (path, method, body, done) => run(async () => {
    await write(path, method, body); done?.(); await load(tab); setNotice('Saved.');
  });
  const chooseGroup = (id) => run(async () => {
    setDetails(await api('/groups/' + id)); setGroupId(id); setChannelId(''); setEditId(''); setSchedule(emptySchedule);
  });
  const updateTurn = (key, value) => setSchedule((previous) => ({ ...previous, [key]: value }));
  const selectChannel = (id) => { setChannelId(id); setEditId(''); setSchedule(emptySchedule); };
  const visibleTurns = turns.filter((item) => !channelId || item.channel_id === channelId).sort((a,b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const peopleInChannel = details?.members.filter((item) => item.channel_id === channelId) ?? [];
  const set = (name, value) => setFilter((current) => ({ ...current, [name]: value }));

  return <>
    <Text style={styles.heading} accessibilityRole="header">{administrator ? 'Administration' : 'Irrigation coordination'}</Text>
    <Options value={tab} onChange={(value) => !busy && setTab(value)} items={[
      ...(administrator ? [['overview','Overview'],['users','Users']] : []),
      ['channels','Channels & turns'], ['monitor','Handovers'], ['incidents','Incidents'],
      ...(administrator ? [['audit','Audit history']] : []),
    ]} />
    <Feedback {...{ busy, error, notice }} />
    <Button title="Refresh" secondary disabled={busy} onPress={refresh} />
    {tab === 'overview' && <Card title="System activity"><View style={styles.row}>
      {Object.entries(stats).map(([key,count]) => <View key={key} style={[styles.badge,{ minWidth: 120 }]}>
        <Text style={styles.muted}>{statsLabels[key] ?? key}</Text><Text style={styles.subheading}>{count}</Text>
      </View>)}
    </View></Card>}
    {tab === 'users' && <Card title="Find accounts">
      <Field label="Search by name, email, or phone" value={filter.q} onChangeText={(value) => set('q', value)} />
      <Options items={[[ '', 'All roles'], ...roleChoices]} value={filter.role} onChange={(value) => set('role',value)} />
      <Options items={[[ '', 'Any verification'],['yes','Verified'],['no','Unverified']]} value={filter.verified} onChange={(value) => set('verified',value)} />
      <Options items={[[ '', 'Any status'],['active','Active'],['suspended','Suspended']]} value={filter.status} onChange={(value) => set('status',value)} />
      <Button title="Apply filters" disabled={busy} onPress={() => run(() => load('users',0))} />
      {!people.length && <Text style={styles.muted}>No matching accounts.</Text>}
      {people.map((person) => <View key={person.id} style={styles.separator}>
        <Text style={styles.subheading}>{person.user_profiles?.name ?? person.email}</Text>
        <Text style={styles.text}>{person.email} · {person.user_profiles?.phone}</Text>
        <Text style={styles.muted}>{person.role} · {person.verified_at ? 'Verified' : 'Unverified'} · {person.suspended_at ? 'Suspended' : 'Active'}</Text>
        <Text style={styles.muted}>{person.user_profiles?.phone_verified_at ? 'Phone ownership verified' : 'Phone ownership pending'}</Text>
        {person.role === 'COORDINATOR' && <Text selectable style={styles.muted}>Coordinator ID {person.id}</Text>}
        {person.id !== user.id && <View style={styles.row}>
          {person.verified_at && !person.suspended_at && !person.user_profiles?.phone_verified_at && <Button title="Record checked phone ownership"
            secondary disabled={busy} onPress={() => mutate('/admin/users/' + person.id + '/verify-phone','POST',{ phone: person.user_profiles.phone })} />}
          <Button title={person.suspended_at ? 'Reactivate' : 'Suspend'} secondary disabled={busy}
            onPress={() => mutate('/admin/users/' + person.id + '/status','PATCH',{ suspended: !person.suspended_at })} />
          {roleChoices.filter(([role]) => role !== person.role).map(([role,name]) => <Button key={role} title={'Make ' + name.toLowerCase()} secondary disabled={busy}
            onPress={() => mutate('/admin/users/' + person.id + '/role','PATCH',{ role })} />)}
        </View>}
      </View>)}
      <View style={styles.row}>
        <Button title="Previous page" secondary disabled={busy || page === 0} onPress={() => run(() => load('users',page - 1))} />
        <Button title="Next page" secondary disabled={busy || people.length < 50} onPress={() => run(() => load('users',page + 1))} />
      </View>
    </Card>}
    {tab === 'channels' && <>
      <Card title="Irrigation groups">
        <Options items={groups.map((item) => [item.id,item.name])} value={groupId} onChange={chooseGroup} />
        <Field label="New group name" value={groupName} onChangeText={setGroupName} />
        {administrator && <Field label="Coordinator ID" value={coordinatorId} onChangeText={setCoordinatorId} />}
        <Button title="Create group" disabled={busy || !groupName} onPress={() => mutate('/groups','POST',{ name: groupName, coordinatorId },() => setGroupName(''))} />
        {administrator && !!groupId && <Button title="Assign selected group to coordinator" secondary disabled={busy || !coordinatorId}
          onPress={() => mutate('/groups/' + groupId, 'PATCH', { coordinatorId })} />}
      </Card>
      {!!groupId && <Card title="Channels and members">
        <Options items={(details?.channels ?? []).map((item) => [item.id,item.name])} value={channelId} onChange={selectChannel} />
        <Field label="New channel name" value={channelName} onChangeText={setChannelName} />
        <Button title="Create channel" disabled={busy || !channelName}
          onPress={() => mutate('/groups/' + groupId + '/channels','POST',{ name: channelName },() => setChannelName(''))} />
        {!!channelId && <>
          <Field label="Verified farmer email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
          <Button title="Add farmer to channel" disabled={busy || !email}
            onPress={() => mutate('/groups/' + groupId + '/members','POST',{ channelId, email },() => setEmail(''))} />
          {peopleInChannel.map((member) => <View key={member.user_id} style={styles.row}>
            <Text style={styles.text}>{member.name}</Text>
            <Button title="Remove member" secondary disabled={busy} onPress={() =>
              mutate('/groups/' + groupId + '/members/' + member.user_id + '?channelId=' + channelId, 'DELETE')} />
          </View>)}
        </>}
      </Card>}
      {!!channelId && <Card title={editId ? 'Edit turn' : 'Schedule a turn'}>
        <Options items={peopleInChannel.map((member) => [member.user_id,member.name])} value={schedule.farmerId}
          onChange={(value) => updateTurn('farmerId',value)} />
        <Field label="Start with time zone" placeholder="2026-12-01T08:00:00+05:30" value={schedule.startsAt} onChangeText={(value) => updateTurn('startsAt',value)} />
        <Field label="End with time zone" placeholder="2026-12-01T10:00:00+05:30" value={schedule.endsAt} onChangeText={(value) => updateTurn('endsAt',value)} />
        <Button title="Save turn" disabled={busy || !schedule.farmerId || !schedule.startsAt || !schedule.endsAt} onPress={() =>
          mutate(editId ? '/schedules/' + editId : '/schedules', editId ? 'PATCH' : 'POST', { channelId, ...schedule },
            () => { setEditId(''); setSchedule(emptySchedule); })} />
      </Card>}
      <Card title="Turn sequence">
        {!visibleTurns.length && <Text style={styles.muted}>There are no scheduled turns.</Text>}
        {visibleTurns.map((turn) => <View key={turn.id} style={styles.separator}>
          <Text style={styles.text}>{turn.farmer_name} · {dateTime(turn.starts_at)}–{dateTime(turn.ends_at)}</Text>
          <Status value={turn.status} />
          {!!channelId && turn.status === 'SCHEDULED' && <View style={styles.row}>
            <Button title="Edit" secondary disabled={busy} onPress={() => {
              setEditId(turn.id); setSchedule({ farmerId: turn.farmer_id, startsAt: turn.starts_at, endsAt: turn.ends_at });
            }} />
            <Button title="Cancel turn" secondary disabled={busy} onPress={() => mutate('/schedules/' + turn.id,'DELETE')} />
          </View>}
        </View>)}
      </Card>
    </>}
    {tab === 'monitor' && <Card title="Handover monitor">
      {!handoffs.length && <Text style={styles.muted}>No handovers recorded.</Text>}
      {handoffs.map((item) => <View key={item.id} style={styles.separator}>
        <Text style={styles.text}>{item.from_name} → {item.to_name}</Text>
        <Status value={item.status} />
        <Text style={styles.muted}>Release · {dateTime(item.released_at)} · Receipt · {dateTime(item.received_at)}</Text>
      </View>)}
    </Card>}
    {tab === 'incidents' && <ReportList incidents={incidents} busy={busy}
      classify={(id,status,evidence,done) => mutate('/incidents/' + id + '/classify','POST',{ status,evidence },done)}
      resolve={(id,resolution,done) => mutate('/incidents/' + id + '/resolve','POST',{ resolution },done)} />}
    {tab === 'audit' && <Card title="Recent activity">
      {audit.map((item) => <View key={item.id} style={styles.separator}>
        <Text style={styles.text}>{item.event.replaceAll('_',' ')}</Text>
        <Text style={styles.muted}>{dateTime(item.created_at)}</Text>
      </View>)}
    </Card>}
  </>;
}
