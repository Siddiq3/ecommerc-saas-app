import { StyleSheet, View } from 'react-native';
import { DIETS } from '@storeflick/shared';
import { Body, Label, Touchable } from './ui.jsx';
import { useT } from '../state/locale.jsx';
import { msg } from '../lib/i18n.js';
import { colors, radius, space } from '../theme.js';

/**
 * The food mark on Indian menus: a square outline with a dot (veg green, egg amber) or a triangle (non-veg red).
 * The same fixed colours as the website, never the shop's own.
 */
export const DIET_COLORS = { veg: '#138a36', nonveg: '#c62828', egg: '#b8860b' };
const DIET_NAMES = { veg: msg('Veg'), nonveg: msg('Non-veg'), egg: msg('Egg') };

export const DietMark = ({ diet, size = 16 }) => {
  if (!DIET_COLORS[diet]) return null;
  const color = DIET_COLORS[diet];
  const inner = size * 0.42;
  return (
    <View style={[styles.box, { width: size, height: size, borderColor: color }]} accessibilityLabel={DIET_NAMES[diet]}>
      {diet === 'nonveg'
        ? <View style={[styles.triangle, { borderLeftWidth: inner / 1.6, borderRightWidth: inner / 1.6, borderBottomWidth: inner, borderBottomColor: color }]} />
        : <View style={{ width: inner, height: inner, borderRadius: inner, backgroundColor: color }} />}
    </View>
  );
};

/** Veg / Non-veg / Egg as three large buttons: one tap, readable at arm's length in a kitchen. */
export const DietPicker = ({ value, onChange }) => {
  const t = useT();
  return (
    <View style={styles.picker}>
      <Label>{t('Food type')}</Label>
      <View style={styles.row} accessibilityRole="radiogroup">
        {DIETS.map((diet) => {
          const on = value === diet;
          return (
            <Touchable key={diet} onPress={() => onChange(diet)} accessibilityRole="radio" accessibilityState={{ checked: on }}
              style={[styles.option, on && { borderColor: DIET_COLORS[diet], backgroundColor: `${DIET_COLORS[diet]}14` }]}>
              <DietMark diet={diet} size={18} />
              <Body strong={on} numberOfLines={1}>{t(DIET_NAMES[diet])}</Body>
            </Touchable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  box: { borderWidth: 1.6, borderRadius: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  triangle: { width: 0, height: 0, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderStyle: 'solid' },
  picker: { marginBottom: space.lg, gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  option: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.sm, borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.sm, backgroundColor: colors.surface },
});
