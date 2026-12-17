import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, radius, space, type } from '../theme.js';

/**
 * The punch card as the customer holds it (same drawing as storeflick.in's): card stock in the shop's colour, a
 * punch is a hole through it showing the screen behind, and the last slot is the reward. `punched` 0 is a blank card.
 * boxShadow and the gradient need the new architecture (on in app.json); without it they are simply skipped.
 */
export const PunchCardFace = ({ shopName, name, target, rewardText, colour, punched = 0, badge, dim = false }) => {
  const slots = Math.max(1, target);
  const cols = slots <= 5 ? slots : slots <= 8 ? 4 : 5;
  return (
    <View
      style={[styles.card, { backgroundColor: colour, boxShadow: `0 16px 24px -16px ${colour}, 0 1px 2px rgba(16,16,20,0.14)` }, dim && styles.dim]}
      accessible
      accessibilityLabel={`${shopName}. ${name}. ${punched}/${slots}. ${rewardText}`}
    >
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text style={styles.shop} numberOfLines={1}>{shopName}</Text>
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
        </View>
        {badge ? <Text style={styles.badge}>{badge}</Text> : null}
      </View>

      <View style={styles.grid}>
        {Array.from({ length: slots }, (_, i) => {
          const hole = i < punched;
          const reward = i === slots - 1;
          return (
            <View key={i} style={{ width: `${100 / cols - 0.1}%`, padding: 5 }}>
              <View style={[styles.slot, hole ? styles.hole : reward ? styles.rewardSlot : styles.emptySlot]}>
                {hole ? null : reward
                  ? <Ionicons name="gift-outline" size={18} color="#ffffff" />
                  : <Text style={styles.number}>{i + 1}</Text>}
              </View>
            </View>
          );
        })}
      </View>

      <View style={styles.foot}>
        <Text style={styles.footText} numberOfLines={2}>{rewardText}</Text>
      </View>
    </View>
  );
};

const white = (a) => `rgba(255,255,255,${a})`;

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    padding: space.lg + 2,
    experimental_backgroundImage: 'linear-gradient(155deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0) 42%)',
  },
  dim: { opacity: 0.6 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  flex: { flex: 1 },
  shop: { ...type.title, fontSize: 21, lineHeight: 26, color: '#ffffff' },
  name: { ...type.caption, fontSize: 13, color: white(0.8), marginTop: 2 },
  badge: {
    ...type.label,
    fontSize: 12,
    color: colors.ink900,
    backgroundColor: white(0.92),
    paddingHorizontal: space.sm + 2,
    paddingVertical: 3,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginTop: space.lg },
  slot: { aspectRatio: 1, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  emptySlot: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: white(0.55) },
  rewardSlot: { borderWidth: 1.5, borderColor: white(0.85) },
  hole: {
    backgroundColor: colors.canvas,
    boxShadow: 'inset 0 4px 5px -1px rgba(16,16,20,0.6), inset 0 -1px 0 rgba(255,255,255,0.7)',
  },
  number: { fontFamily: fonts.semibold, fontSize: 13, color: white(0.8), fontVariant: ['tabular-nums'] },
  foot: { marginTop: space.lg, paddingTop: space.md, borderTopWidth: 1, borderTopColor: white(0.3) },
  footText: { ...type.bodyStrong, color: '#ffffff' },
});
