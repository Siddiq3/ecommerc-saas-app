import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Body, Caption } from './ui.jsx';
import { usePlan } from '../state/plan.jsx';
import { useT } from '../state/locale.jsx';
import { colors, radius, space } from '../theme.js';

/**
 * The trial and plan status banner.
 *
 * Information only: it says where the account stands and does nothing when tapped. The
 * app is consumption-only (see src/state/plan.jsx), so there is no plan, price or
 * purchase link here, and there must not be one.
 */
export const PlanBanner = () => {
  const t = useT();
  const { status, planStatus, free, agri } = usePlan();

  // Khata only is free: no trial or plan to talk about.
  if (!status || free || planStatus === 'subscribed') return null;
  const open = agri ? t('Billing works while your trial lasts.') : t('Your store is open while your trial lasts.');

  const days = agri && status.trialEndsAt
    ? Math.max(0, Math.ceil((Date.parse(status.trialEndsAt) - Date.now()) / 86_400_000))
    : status.trialDaysRemaining ?? 0;
  const accessDays = status.accessDaysRemaining ?? 0;

  const content = {
    trial_active:
      days <= 1
        ? { tone: 'warn', icon: 'time-outline', title: t('Your free trial ends today'), body: agri ? t('Billing works until the trial ends.') : t('Your store stays open until the trial ends.') }
        : { tone: 'info', icon: 'sparkles-outline', title: t('{n} days left in your free trial', { n: days }), body: open },
    trial_expired: {
      tone: 'stop',
      icon: 'lock-closed-outline',
      title: t('Free trial ended'),
      body: t('Your free trial has ended. Your account is currently inactive.'),
    },
    cancelled: {
      tone: 'warn',
      icon: 'information-circle-outline',
      title: t('Subscription cancelled'),
      body: accessDays > 0
        ? t(accessDays === 1 ? 'You have access for {n} more day.' : 'You have access for {n} more days.', { n: accessDays })
        : t('Your subscription has been cancelled.'),
    },
  }[planStatus];

  if (!content) return null;

  const palette = {
    info: { bg: colors.accent50, fg: colors.accent900, icon: colors.accent700 },
    warn: { bg: colors.warningTint, fg: '#78350f', icon: colors.warning },
    stop: { bg: colors.dangerTint, fg: '#7f1d1d', icon: colors.danger },
  }[content.tone];

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${content.title}. ${content.body}`}
      style={[styles.banner, { backgroundColor: palette.bg }]}
    >
      <Ionicons name={content.icon} size={20} color={palette.icon} />
      <View style={{ flex: 1 }}>
        <Body strong style={{ color: palette.fg }}>{content.title}</Body>
        <Caption style={{ color: palette.fg, opacity: 0.85 }}>{content.body}</Caption>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    marginBottom: space.lg,
  },
});
