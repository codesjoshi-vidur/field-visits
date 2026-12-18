import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated, AppState, FlatList, Pressable, SafeAreaView, StyleSheet, Switch, Text, TextInput, View,
  type StyleProp, type ViewStyle,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { addVisit, loadVisits, syncPending, summarize, type Visit, type VisitInput } from './src/visits';
import { network, sendVisit } from './src/api';

const OUTCOMES = ['Order placed', 'Follow up', 'Not interested', 'Closed'];
const isToday = (ts: number) => new Date(ts).toDateString() === new Date().toDateString();

const C = {
  bg: '#000000',
  card: '#111111',
  border: '#232323',
  text: '#ffffff',
  muted: '#8b8b8b',
  accent: '#dc1f3e',
  okBg: 'rgba(74,222,128,0.14)',
  ok: '#4ade80',
  waitBg: 'rgba(245,165,36,0.14)',
  wait: '#f5a524',
};

function FadeIn({ children, delay = 0, dx = 0, dy = 16, style }: {
  children: ReactNode; delay?: number; dx?: number; dy?: number; style?: StyleProp<ViewStyle>;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 450, delay, useNativeDriver: true }).start();
  }, [v, delay]);
  const move = v.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <Animated.View
      style={[style, {
        opacity: v,
        transform: [
          { translateX: Animated.multiply(move, dx) },
          { translateY: Animated.multiply(move, dy) },
        ],
      }]}
    >
      {children}
    </Animated.View>
  );
}

function Tap({ onPress, disabled, style, children }: {
  onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (toValue: number) =>
    Animated.spring(scale, { toValue, speed: 40, bounciness: 0, useNativeDriver: true }).start();
  return (
    <Pressable onPress={onPress} disabled={disabled} onPressIn={() => to(0.96)} onPressOut={() => to(1)}>
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

function Badge({ visit }: { visit: Visit }) {
  const pop = useRef(new Animated.Value(1)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (visit.synced) {
      Animated.sequence([
        Animated.timing(pop, { toValue: 1.3, duration: 120, useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, useNativeDriver: true }),
      ]).start();
    }
  }, [visit.synced, pop]);

  useEffect(() => {
    if (visit.synced) { pulse.setValue(1); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [visit.synced, pulse]);

  const label = visit.synced ? 'Synced' : visit.attempts ? `Retrying (${visit.attempts})` : 'Not synced';
  return (
    <Animated.View
      style={[s.badge, visit.synced ? s.okBadge : s.waitBadge, { opacity: pulse, transform: [{ scale: pop }] }]}
    >
      <Text style={[s.badgeText, { color: visit.synced ? C.ok : C.wait }]}>{label}</Text>
    </Animated.View>
  );
}

export default function App() {
  const [screen, setScreen] = useState<'list' | 'form'>('list');
  const [visits, setVisits] = useState<Visit[]>([]);
  const [offline, setOffline] = useState(false);

  const sync = useCallback(async (force = false) => {
    setVisits(await syncPending({ send: sendVisit, force }));
  }, []);

  useEffect(() => {
    loadVisits().then(setVisits).then(() => sync());
    const t = setInterval(() => sync(), 5000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && sync());
    return () => { clearInterval(t); sub.remove(); };
  }, [sync]);

  const toggleOffline = (v: boolean) => { network.offline = v; setOffline(v); };

  const onSave = async (data: VisitInput) => {
    setVisits(await addVisit(data));
    setScreen('list');
    sync();
  };

  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      {screen === 'list' ? (
        <FadeIn key="list" dx={-24} dy={0} style={s.flex}>
          <List visits={visits.filter((v) => isToday(v.createdAt))} offline={offline}
            onOffline={toggleOffline} onAdd={() => setScreen('form')} onSync={() => sync(true)} />
        </FadeIn>
      ) : (
        <FadeIn key="form" dx={24} dy={0} style={s.flex}>
          <Form onSave={onSave} onCancel={() => setScreen('list')} />
        </FadeIn>
      )}
    </SafeAreaView>
  );
}

function Header({ title }: { title: string }) {
  const bar = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(bar, { toValue: 1, duration: 600, delay: 150, useNativeDriver: true }).start();
  }, [bar]);
  return (
    <FadeIn dy={-12}>
      <Text style={s.h1}>{title}</Text>
      <Animated.View style={[s.bar, { transform: [{ scaleX: bar }] }]} />
    </FadeIn>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <View style={s.stat}>
      <Text style={[s.statValue, warn && { color: C.wait }]}>{value}</Text>
      <Text style={s.muted}>{label}</Text>
    </View>
  );
}

function List({ visits, offline, onOffline, onAdd, onSync }: {
  visits: Visit[];
  offline: boolean;
  onOffline: (v: boolean) => void;
  onAdd: () => void;
  onSync: () => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending'>('all');
  const { total, orders, pending } = summarize(visits);
  const shown = filter === 'pending' ? visits.filter((v) => !v.synced) : visits;
  return (
    <View style={s.flex}>
      <Header title="Today's visits" />
      {offline && (
        <FadeIn dy={-8}>
          <View style={s.banner}>
            <Text style={s.bannerText}>Offline: visits are saved on this phone and will sync when you are back online.</Text>
          </View>
        </FadeIn>
      )}
      <FadeIn delay={80} style={s.stats}>
        <Stat label="Visits" value={total} />
        <Stat label="Orders" value={orders} />
        <Stat label="Pending" value={pending} warn={pending > 0} />
      </FadeIn>
      <FadeIn delay={120} style={s.row}>
        <Text style={s.text}>Simulate offline</Text>
        <Switch value={offline} onValueChange={onOffline}
          trackColor={{ false: '#2a2a2a', true: C.accent }} thumbColor="#fff" />
      </FadeIn>
      <View style={s.filters}>
        {(['all', 'pending'] as const).map((f) => (
          <Tap key={f} onPress={() => setFilter(f)} style={[s.chip, filter === f && s.chipOn]}>
            <Text style={s.text}>{f === 'all' ? 'All' : 'Pending'}</Text>
          </Tap>
        ))}
        <Pressable onPress={onSync} style={s.syncNow}><Text style={s.link}>Sync now</Text></Pressable>
      </View>
      <FlatList
        data={shown}
        keyExtractor={(v) => v.id}
        ListEmptyComponent={<Text style={s.muted}>{filter === 'pending' ? 'Everything is synced.' : 'No visits yet today.'}</Text>}
        renderItem={({ item: v, index }) => (
          <FadeIn delay={Math.min(index, 8) * 70 + 200}>
            <View style={s.card}>
              <View style={s.flex}>
                <Text style={s.title}>{v.shop}</Text>
                <Text style={s.muted}>
                  {new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {v.outcome}
                  {v.note ? ` · ${v.note}` : ''}
                </Text>
              </View>
              <Badge visit={v} />
            </View>
          </FadeIn>
        )}
      />
      <Tap style={s.btn} onPress={onAdd}><Text style={s.btnText}>+ Log visit</Text></Tap>
    </View>
  );
}

function Form({ onSave, onCancel }: { onSave: (d: VisitInput) => void; onCancel: () => void }) {
  const [shop, setShop] = useState('');
  const [outcome, setOutcome] = useState(OUTCOMES[0]);
  const [note, setNote] = useState('');
  return (
    <View style={s.flex}>
      <Header title="Log a visit" />
      <FadeIn delay={100}>
        <TextInput style={s.input} placeholder="Shop name" placeholderTextColor={C.muted}
          value={shop} onChangeText={setShop} />
      </FadeIn>
      <FadeIn delay={180} style={s.chips}>
        {OUTCOMES.map((o) => (
          <Tap key={o} onPress={() => setOutcome(o)} style={[s.chip, o === outcome && s.chipOn]}>
            <Text style={s.text}>{o}</Text>
          </Tap>
        ))}
      </FadeIn>
      <FadeIn delay={260}>
        <TextInput style={[s.input, { height: 90 }]} placeholder="Note" placeholderTextColor={C.muted}
          multiline value={note} onChangeText={setNote} />
      </FadeIn>
      <FadeIn delay={340}>
        <Tap style={[s.btn, !shop.trim() && { opacity: 0.35 }]} disabled={!shop.trim()}
          onPress={() => onSave({ shop, outcome, note })}>
          <Text style={s.btnText}>Save</Text>
        </Tap>
        <Pressable onPress={onCancel}><Text style={[s.link, { textAlign: 'center' }]}>Cancel</Text></Pressable>
      </FadeIn>
    </View>
  );
}

const s = StyleSheet.create({
  banner: { backgroundColor: 'rgba(220,31,62,0.15)', borderColor: C.accent, borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 12 },
  bannerText: { color: C.text, fontSize: 13 },
  stats: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  stat: { flex: 1, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 12 },
  statValue: { color: C.text, fontSize: 24, fontWeight: '700' },
  filters: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 12 },
  syncNow: { marginLeft: 'auto' },
  root: { flex: 1, backgroundColor: C.bg, padding: 16, paddingTop: 48 },
  flex: { flex: 1 },
  h1: { fontSize: 30, fontWeight: '700', color: C.text, letterSpacing: -0.5 },
  bar: { width: 48, height: 4, borderRadius: 2, backgroundColor: C.accent, marginTop: 8, marginBottom: 16, transformOrigin: 'left' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  text: { color: C.text },
  link: { color: C.accent, marginVertical: 12, fontWeight: '600' },
  muted: { color: C.muted, marginTop: 2 },
  card: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, padding: 14,
    borderRadius: 14, borderWidth: 1, borderColor: C.border, marginBottom: 10,
  },
  title: { fontWeight: '600', fontSize: 16, color: C.text },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  okBadge: { backgroundColor: C.okBg },
  waitBadge: { backgroundColor: C.waitBg },
  btn: { backgroundColor: C.accent, padding: 15, borderRadius: 999, alignItems: 'center', marginVertical: 8 },
  btnText: { color: '#fff', fontWeight: '700' },
  input: {
    backgroundColor: C.card, color: C.text, borderRadius: 14, padding: 14, marginBottom: 14,
    borderWidth: 1, borderColor: C.border,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
});
