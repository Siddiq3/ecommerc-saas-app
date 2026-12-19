import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert as RNAlert, Modal, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SvgXml } from 'react-native-svg';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '../../src/components/Screen.jsx';
import {
  Alert, Body, Button, Caption, Card, EmptyState, ErrorState, Field, Heading, Pill, Touchable,
} from '../../src/components/ui.jsx';
import { SkeletonScreen } from '../../src/components/Skeleton.jsx';
import { AdBanner } from '../../src/components/AdBanner.jsx';
import { PunchCardFace } from '../../src/components/loyalty.jsx';
import { Sheet } from '../../src/components/Sheet.jsx';
import { useToast } from '../../src/components/Toast.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { useT } from '../../src/state/locale.jsx';
import { useAction, useAsync, useRefreshOnFocus } from '../../src/lib/useAsync.js';
import { qrSvg } from '../../src/lib/qr.js';
import { prepareInterstitial, showInterstitial } from '../../src/lib/ads.js';
import { loyalty } from '../../src/api/endpoints.js';
import { colors, radius, space, type } from '../../src/theme.js';

/**
 * Punch cards (docs/PRD/LOYALTY_PUNCH_CARDS.md).
 *
 * Staff: Give punch shows a one-time QR the customer scans with their own camera (no app, no sign-up), and this
 * screen watches it until it is used. Redeem scans the QR on the customer's reward (or takes its 6-digit code) and
 * asks for a confirm. Owners and managers also set the card up, pause it and print the counter poster.
 */

const POLL_MS = 2000;
const CARD_ID = /\/c\/([0-9A-HJKMNP-TV-Z]{26})/;

const FAILURE_TEXT = {
  COOLDOWN: 'This customer already got a punch recently. Give this code to the next customer.',
  PROGRAM_INACTIVE: 'The punch card is paused.',
};

const escape = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const posterHtml = ({ shop, program, svg, colour }) => `<!doctype html><html><head><meta charset="utf-8">
<style>
  @page { size: A5; margin: 0; }
  body { margin: 0; font-family: -apple-system, Roboto, 'Noto Sans', sans-serif; color: #101014; }
  .page { height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 28px; box-sizing: border-box; border: 14px solid ${colour}; }
  h1 { font-size: 32px; margin: 0 0 4px; }
  .offer { font-size: 24px; font-weight: 700; color: ${colour}; margin: 6px 0 20px; }
  .qr { width: 55%; max-width: 280px; padding: 14px; background: #fff; border-radius: 16px; border: 2px solid #e6e6ea; }
  .qr svg { width: 100%; height: auto; display: block; }
  .how { font-size: 15px; margin-top: 16px; color: #45454f; }
</style></head><body><div class="page">
  <h1>${escape(shop)}</h1>
  <div class="offer">Collect ${program.target} punches, get ${escape(program.rewardText)}</div>
  <div class="qr">${svg}</div>
  <div class="how">Ask for your punch QR when you pay. Scan this to see your card.</div>
</div></body></html>`;

/* ───────────── Give punch ───────────── */

const PunchSheet = ({ visible, onClose, businessId, onChanged, program, shopName }) => {
  const t = useT();
  const toast = useToast();
  const [code, setCode] = useState(null); // { tokenId, url, expiresAt, svg }
  const [status, setStatus] = useState(null); // { status, result?, failure? }
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState(null);
  const [undoing, setUndoing] = useState(false);

  const make = async () => {
    setCode(null);
    setStatus(null);
    setError(null);
    try {
      const token = await loyalty.newPunchCode(businessId);
      setCode({ ...token, svg: await qrSvg(token.url) });
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    if (visible) make();
    else { setCode(null); setStatus(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Watch the code until the customer has used it or it runs out.
  const done = status?.status === 'USED' || status?.status === 'EXPIRED';
  useEffect(() => {
    if (!code || done) return undefined;
    const tick = () => setSecondsLeft(Math.max(0, Math.round((new Date(code.expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const clock = setInterval(tick, 1000);
    const poll = setInterval(async () => {
      try {
        const next = await loyalty.punchCodeStatus(businessId, code.tokenId);
        setStatus(next);
        if (next.status === 'USED') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          onChanged();
        }
      } catch {
        // A missed poll is retried on the next tick.
      }
    }, POLL_MS);
    return () => { clearInterval(clock); clearInterval(poll); };
  }, [code, done, businessId, onChanged]);

  const undo = async () => {
    setUndoing(true);
    try {
      await loyalty.undo(businessId, status.result.cardId);
      toast.success(t('Punch undone'));
      onChanged();
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setUndoing(false);
    }
  };

  const result = status?.result;
  return (
    <Sheet visible={visible} onClose={onClose} title={t('Give punch')}>
      {error ? <Alert message={error} /> : null}
      {status?.status === 'USED' && result ? (
        <View style={styles.center}>
          <Heading style={styles.center}>{result.completed ? t('Card full! The customer has earned the reward.') : t('Punch added')}</Heading>
          <Caption style={styles.gapXs}>{result.customer ?? (result.newCustomer ? t('New customer') : t('Customer'))}</Caption>
          <View style={styles.sheetCard}>
            <PunchCardFace shopName={shopName} name={program.name} target={result.target} rewardText={program.rewardText} colour={program.colour ?? colors.accent600} punched={result.count} />
          </View>
          <Button title={t('Next customer')} onPress={make} style={styles.gap} />
          <Button title={t('Undo this punch')} variant="secondary" onPress={undo} loading={undoing} style={styles.gapSm} />
        </View>
      ) : status?.status === 'EXPIRED' || (code && secondsLeft === 0 && !status) ? (
        <View style={styles.center}>
          <Body>{t('This code expired.')}</Body>
          <Button title={t('Make a new code')} onPress={make} style={styles.gap} />
        </View>
      ) : code ? (
        <View style={styles.center}>
          <Body strong>{t('Ask the customer to scan this with their phone camera')}</Body>
          <View style={styles.qr}><SvgXml xml={code.svg} width="100%" height="100%" /></View>
          <Caption>{t('Works once · {s} s left', { s: secondsLeft })}</Caption>
          {FAILURE_TEXT[status?.failure] ? <Alert tone="warning" message={t(FAILURE_TEXT[status.failure])} /> : null}
        </View>
      ) : !error ? (
        <Caption style={styles.center}>{t('Making a code…')}</Caption>
      ) : null}
    </Sheet>
  );
};

/* ───────────── Redeem ───────────── */

const ScanModal = ({ visible, onClose, onCardId }) => {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const seen = useRef(false);

  useEffect(() => {
    seen.current = false;
    if (visible && permission && !permission.granted && permission.canAskAgain) requestPermission();
  }, [visible, permission, requestPermission]);

  const onScanned = ({ data }) => {
    const match = CARD_ID.exec(String(data));
    if (!match || seen.current) return;
    seen.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    onCardId(match[1]);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.camera}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={visible ? onScanned : undefined}
          />
        ) : (
          <Body style={styles.cameraText}>{t('Allow the camera to scan the customer’s reward QR.')}</Body>
        )}
        <Touchable onPress={onClose} style={[styles.close, { top: insets.top + space.md }]} accessibilityLabel={t('Close')}>
          <Ionicons name="close" size={28} color="#fff" />
        </Touchable>
      </View>
    </Modal>
  );
};

const RedeemSheet = ({ visible, onClose, businessId, onChanged }) => {
  const t = useT();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [card, setCard] = useState(null);
  const [scanning, setScanning] = useState(false);
  const find = useAction((input) => loyalty.lookup(businessId, input));
  const confirm = useAction(() => loyalty.redeem(businessId, card.cardId));

  useEffect(() => {
    if (!visible) { setCode(''); setCard(null); find.clearError(); confirm.clearError(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const lookup = async (input) => {
    setScanning(false);
    try { setCard(await find.run(input)); } catch { /* shown below */ }
  };

  const redeem = async () => {
    try {
      await confirm.run();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      toast.success(t('Reward given'));
      onChanged();
      onClose();
    } catch { /* shown below */ }
  };

  const ready = card?.status === 'COMPLETED';
  const error = find.error ?? confirm.error;
  return (
    <Sheet visible={visible} onClose={onClose} title={t('Redeem reward')}>
      {card ? (
        <View>
          <Card style={styles.redeemCard}>
            <Heading>{card.terms.rewardText}</Heading>
            <Caption>{card.terms.name} · {card.count} / {card.terms.target}</Caption>
            {card.customer ? <Caption>{card.phone ? `${card.customer} · ${card.phone}` : card.customer}</Caption> : null}
            <View style={styles.gapSm}>
              <Pill
                label={{ COMPLETED: t('Ready'), ACTIVE: t('Not full yet'), REDEEMED: t('Already used'), EXPIRED: t('Expired') }[card.status]}
                tone={ready ? 'green' : 'red'}
              />
            </View>
          </Card>
          {error ? <Alert message={error.message} /> : null}
          {ready ? <Button title={t('Confirm — give the reward')} onPress={redeem} loading={confirm.pending} style={styles.gap} /> : null}
          <Button title={t('Back')} variant="secondary" onPress={() => setCard(null)} style={styles.gapSm} />
        </View>
      ) : (
        <View>
          <Button title={t('Scan customer’s QR')} icon={<Ionicons name="scan-outline" size={18} color="#ffffff" />} onPress={() => setScanning(true)} />
          <Caption style={[styles.center, styles.gap]}>{t('or type the 6-digit code on their card')}</Caption>
          <Field
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            voice={false}
            latin
          />
          {error ? <Alert message={error.message} /> : null}
          <Button title={t('Find reward')} onPress={() => lookup({ code })} disabled={code.length !== 6} loading={find.pending} style={styles.gapSm} />
        </View>
      )}
      <ScanModal visible={scanning} onClose={() => setScanning(false)} onCardId={(cardId) => lookup({ cardId })} />
    </Sheet>
  );
};

/* ───────────── Screen ───────────── */

/** Today and the last 30 days side by side, one row per measure, so the two periods read across. */
const StatsTable = ({ t, today, month }) => {
  const rows = [
    [t('Punches'), 'punches'],
    [t('New cards'), 'cards'],
    [t('Cards filled'), 'filled'],
    [t('Rewards given'), 'redeemed'],
  ];
  return (
    <Card style={styles.gapLg}>
      <View style={styles.tableRow}>
        <View style={styles.tableLabel} />
        <Caption style={styles.tableNum}>{t('Today')}</Caption>
        <Caption style={styles.tableNum}>{t('Last 30 days')}</Caption>
      </View>
      {rows.map(([label, key]) => (
        <View key={key} style={[styles.tableRow, styles.tableLine]}>
          <Body style={styles.tableLabel}>{label}</Body>
          <Text style={[styles.figure, styles.tableNum]}>{today[key] ?? 0}</Text>
          <Text style={[styles.figure, styles.tableNum]}>{month[key] ?? 0}</Text>
        </View>
      ))}
    </Card>
  );
};

const ManageRow = ({ icon, label, onPress, busy, danger, last }) => (
  <Touchable onPress={busy ? undefined : onPress} style={[styles.manageRow, !last && styles.manageLine]} accessibilityLabel={label}>
    <Ionicons name={icon} size={19} color={danger ? colors.danger : colors.ink600} />
    <Body style={[styles.flex, danger && { color: colors.danger }]}>{label}</Body>
    {busy ? <ActivityIndicator size="small" color={colors.ink400} /> : <Ionicons name="chevron-forward" size={17} color={colors.ink400} />}
  </Touchable>
);

export default function LoyaltyScreen() {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const { businessId, business } = useAuth();
  const canManage = ['owner', 'manager'].includes(business?.role);
  const { data, error, loading, reload, onRefresh, refreshing } = useAsync(() => loyalty.overview(businessId), [businessId]);
  useFocusEffect(useRefreshOnFocus(reload));
  const [sheet, setSheet] = useState(null); // 'punch' | 'redeem'
  const [busy, setBusy] = useState(null);
  // Leaving the punch card screen is a natural break; never while a punch or redeem sheet is open.
  useEffect(() => { prepareInterstitial(); return () => { showInterstitial(); }; }, []);

  if (loading && !data) return <SkeletonScreen />;
  if (error && !data) return <Screen><ErrorState error={error} onRetry={reload} /></Screen>;

  const program = data?.program;
  if (!program) {
    return (
      <Screen>
        <EmptyState
          icon="🎟️"
          title={t('Digital punch card')}
          message={canManage
            ? t('Reward regular customers: e.g. 10 punches, 1 free coffee. Customers scan a QR at your counter. No app or sign-up for them.')
            : t('Ask the shop owner to set up the punch card.')}
          action={canManage ? <Button title={t('Set up punch card')} onPress={() => router.push('/loyalty/setup')} /> : null}
        />
        <AdBanner bottomControls={0} />
      </Screen>
    );
  }

  const active = program.status === 'ACTIVE';
  const colour = program.colour ?? colors.accent600;

  const setStatus = (action) => {
    const run = async () => {
      setBusy(action);
      try {
        await loyalty.setStatus(businessId, program.programId, action);
        reload();
      } catch (e) {
        toast.error(e.message);
      } finally {
        setBusy(null);
      }
    };
    if (action !== 'end') return run();
    return RNAlert.alert(
      t('End this punch card?'),
      t('No more punches can be given. Rewards customers have already earned can still be redeemed. You can then start a new card.'),
      [{ text: t('Cancel'), style: 'cancel' }, { text: t('End card'), style: 'destructive', onPress: run }],
    );
  };

  const sharePoster = async () => {
    setBusy('poster');
    try {
      const svg = await qrSvg(data.shopUrl);
      const { uri } = await Print.printToFileAsync({ html: posterHtml({ shop: business?.name, program, svg, colour }) });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: t('Punch card poster'), UTI: 'com.adobe.pdf' });
    } catch {
      toast.error(t('Could not create the poster. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const { today, last30Days } = data.stats;
  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <PunchCardFace
        shopName={business?.name ?? ''}
        name={program.name}
        target={program.target}
        rewardText={program.rewardText}
        colour={colour}
        badge={active ? null : t('Paused')}
        dim={!active}
      />
      {program.ruleText ? <Caption style={styles.rule}>{program.ruleText}</Caption> : null}

      <Button title={t('Give punch')} icon={<Ionicons name="qr-code-outline" size={20} color="#ffffff" />} size="lg" onPress={() => setSheet('punch')} disabled={!active} style={styles.gapLg} />
      <Button title={t('Redeem reward')} icon={<Ionicons name="gift-outline" size={18} color={colors.ink900} />} variant="secondary" onPress={() => setSheet('redeem')} style={styles.gapSm} />
      {!active ? <Caption style={[styles.center, styles.gapSm]}>{t('Paused: resume the card to give punches.')}</Caption> : null}

      <StatsTable t={t} today={today} month={last30Days} />

      {canManage ? (
        <Card padded={false} style={styles.gapLg}>
          <ManageRow icon="print-outline" label={t('Counter poster (PDF)')} onPress={sharePoster} busy={busy === 'poster'} />
          <ManageRow icon="create-outline" label={t('Edit card')} onPress={() => router.push('/loyalty/setup')} />
          <ManageRow
            icon={active ? 'pause-outline' : 'play-outline'}
            label={active ? t('Pause') : t('Resume')}
            onPress={() => setStatus(active ? 'pause' : 'resume')}
            busy={busy === 'pause' || busy === 'resume'}
          />
          <ManageRow icon="close-circle-outline" label={t('End card')} onPress={() => setStatus('end')} busy={busy === 'end'} danger last />
        </Card>
      ) : null}

      <AdBanner bottomControls={0} />

      <PunchSheet visible={sheet === 'punch'} onClose={() => setSheet(null)} businessId={businessId} onChanged={reload} program={program} shopName={business?.name ?? ''} />
      <RedeemSheet visible={sheet === 'redeem'} onClose={() => setSheet(null)} businessId={businessId} onChanged={reload} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', textAlign: 'center' },
  gap: { marginTop: space.lg },
  gapSm: { marginTop: space.sm },
  qr: { width: 240, height: 240, padding: space.md, backgroundColor: colors.surface, borderRadius: radius.md, marginVertical: space.lg },
  gapLg: { marginTop: space.xl },
  gapXs: { marginTop: space.xs },
  sheetCard: { alignSelf: 'stretch', marginTop: space.lg },
  rule: { marginTop: space.sm, paddingHorizontal: space.xs },
  flex: { flex: 1 },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  tableLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  tableLabel: { flex: 1.4 },
  tableNum: { flex: 1, textAlign: 'right' },
  figure: { ...type.heading, fontVariant: ['tabular-nums'], color: colors.ink900 },
  manageRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 54 },
  manageLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  redeemCard: { gap: space.xs },
  camera: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  cameraText: { color: '#fff', textAlign: 'center', padding: space.xl },
  close: { position: 'absolute', right: space.lg, padding: space.sm },
});
